import hashlib
import json
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

from .cad import Build123d, FreeCAD, inspect_step
from .models import CAD, Analysis, Inventory, Plate, Spec
from .providers import Beam

CAD_TOOLS: dict[str, CAD] = {"freecad": FreeCAD(), "build123d": Build123d()}
SOLVERS: dict[str, Analysis] = {"beam": Beam()}


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
    os.replace(tmp, path)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def requirements(spec):
    checks = {
        "DEFLECTION": f"Tip deflection shall be at most {spec.max_deflection_mm} mm.",
        "STRESS": f"Root bending stress shall be at most {spec.max_stress_mpa} MPa.",
        "PRICE": f"Unit cost shall be at most {spec.max_price_usd} USD.",
        "STOCK": "At least one unit shall be available.",
    }
    return "[DOCUMENT]\nTITLE: Shelf requirements\n" + "".join(
        f"\n[REQUIREMENT]\nUID: SHELF-{uid}\nSTATEMENT: {statement}\n"
        for uid, statement in checks.items()
    )


def execute(spec: Spec, root: Path, cad: str, inventory: Inventory, solver="beam"):
    run = root / uuid.uuid4().hex
    run.mkdir(parents=True)

    def event(sender, recipient, action, **data):
        row = {
            "time": datetime.now(UTC).isoformat(),
            "from": sender,
            "to": recipient,
            "action": action,
            **data,
        }
        with (run / "events.jsonl").open("a") as out:
            print(json.dumps(row, allow_nan=False), file=out, flush=True)

    write(run / "spec.json", spec.model_dump())
    (run / "requirements.sdoc").write_text(requirements(spec))
    history = []
    state = {
        "id": run.name,
        "status": "running",
        "cad": cad,
        "solver": solver,
        "inventory": type(inventory).__name__,
        "attempts": history,
    }
    write(run / "state.json", state)
    try:
        feedback = []
        for index, t in enumerate(dict.fromkeys(spec.thicknesses_mm), 1):
            plate = Plate(length=spec.length_mm, width=spec.width_mm, thickness=t)
            folder = run / f"rev-{index}"
            folder.mkdir()
            event(
                "systems",
                "cad",
                "design",
                revision=index,
                feedback=feedback,
                sku=plate.sku,
            )
            write(folder / "plate.json", plate.model_dump())
            CAD_TOOLS[cad].build(plate, folder)
            geometry = inspect_step(plate, folder)
            sha = digest(folder / "plate.step")
            write(folder / "geometry.json", dict(geometry, step_sha256=sha))
            event(
                "cad",
                ["analysis", "procurement"],
                "evaluate",
                revision=index,
                step_sha256=sha,
            )
            with ThreadPoolExecutor(2) as pool:
                study = pool.submit(SOLVERS[solver].evaluate, plate, spec.tip_load_n)
                stock = pool.submit(inventory.lookup, plate.sku)
                results = study.result()
                part = stock.result()
            write(folder / "analysis.json", dict(results, step_sha256=sha))
            write(
                folder / "bom.json",
                {
                    "sku": plate.sku,
                    "quantity": 1,
                    "stock": part.model_dump() if part else None,
                    "step_sha256": sha,
                },
            )
            checks = {
                "SHELF-DEFLECTION": results["deflection_mm"] <= spec.max_deflection_mm,
                "SHELF-STRESS": results["stress_mpa"] <= spec.max_stress_mpa,
                "SHELF-PRICE": part is not None
                and part.price_usd <= spec.max_price_usd,
                "SHELF-STOCK": part is not None and part.available >= 1,
            }
            feedback = [k for k, v in checks.items() if not v]
            record = {
                "revision": index,
                "sku": plate.sku,
                "checks": checks,
                "step_sha256": sha,
            }
            history.append(record)
            event(
                "verification", "systems", "rework" if feedback else "review", **record
            )
            write(run / "state.json", state)
            if not feedback:
                break
        state["status"] = "exhausted" if feedback else "awaiting_review"
        state["hashes"] = {
            str(p.relative_to(run)): digest(p)
            for p in run.rglob("*")
            if p.is_file() and p.name not in ("events.jsonl", "state.json")
        }
    except Exception as exc:
        state.update(status="failed", error=str(exc))
        event("systems", "operator", "failed", error=str(exc))
        raise
    finally:
        write(run / "state.json", state)
    return state
