"""Standalone numerical checks for the civil imaging mount coupon and mission."""

import argparse
import hashlib
import json
import math
import platform
import sys
import warnings
from itertools import pairwise
from pathlib import Path


def number(value, name, *, allow_zero=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{name} must be a number")
    value = float(value)
    if not math.isfinite(value) or value < 0 or (value == 0 and not allow_zero):
        raise ValueError(
            f"{name} must be finite and {'nonnegative' if allow_zero else 'positive'}"
        )
    return value


def nonempty(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a nonempty string")
    return value


def parse_case(case):
    if not isinstance(case, dict) or type(case.get("schemaVersion")) is not int:
        raise ValueError("schemaVersion must be 1")
    if case["schemaVersion"] != 1:
        raise ValueError("schemaVersion must be 1")
    coupon = case["coupon"]
    if not isinstance(coupon, dict) or coupon.get("support") != "clamped-free":
        raise ValueError("coupon.support must be clamped-free")
    if coupon.get("load") != "uniform-transverse":
        raise ValueError("coupon.load must be uniform-transverse")
    coupon = {
        "support": coupon["support"],
        "load": coupon["load"],
        "materialSource": nonempty(coupon["materialSource"], "coupon.materialSource"),
        **{
            key: number(coupon[key], f"coupon.{key}")
            for key in (
                "lengthM",
                "widthM",
                "thicknessM",
                "youngsModulusPa",
                "lineLoadNPerM",
            )
        },
    }
    if coupon["lengthM"] / coupon["thicknessM"] < 10:
        raise ValueError("coupon length-to-thickness ratio must be at least 10")
    meshes = case["meshElements"]
    if (
        not isinstance(meshes, list)
        or len(meshes) < 3
        or any(type(n) is not int or not 1 <= n <= 4096 for n in meshes)
        or any(fine != 2 * coarse for coarse, fine in pairwise(meshes))
    ):
        raise ValueError(
            "meshElements must contain at least three doubling counts from 1 to 4096"
        )
    phases = case["phases"]
    if not isinstance(phases, list) or not phases:
        raise ValueError("phases must be a nonempty array")
    phases = [
        {
            "id": nonempty(phase["id"], "phase.id"),
            "seconds": number(phase["seconds"], "phase.seconds"),
            "watts": number(phase["watts"], "phase.watts", allow_zero=True),
        }
        for phase in phases
    ]
    if len({phase["id"] for phase in phases}) != len(phases):
        raise ValueError("phase IDs must be unique")
    step = number(case["timeStepSeconds"], "timeStepSeconds")
    finest_step = step / 4
    if (
        not finest_step
        or sum(max(1.0, phase["seconds"] / finest_step) + 1 for phase in phases)
        > 100_000
    ):
        raise ValueError("time refinement exceeds the 100000 interval budget")
    tolerances = case["tolerances"]
    tolerances = {
        key: number(tolerances[key], f"tolerances.{key}")
        for key in (
            "benchmarkRelative",
            "meshRelative",
            "balanceRelative",
            "energyAbsoluteWh",
        )
    }
    return {
        "schemaVersion": 1,
        "coupon": coupon,
        "meshElements": meshes,
        "phases": phases,
        "timeStepSeconds": [step, step / 2, finest_step],
        "tolerances": tolerances,
        "fixedDofs": [0, 1],
        "maxTipDeflectionOverLength": 0.02,
    }


def check(value, limit):
    return {
        "status": "pass" if value <= limit else "fail",
        "value": value,
        "limit": limit,
    }


def solve_structure(deck, np, sparse):
    coupon = deck["coupon"]
    length = coupon["lengthM"]
    width = coupon["widthM"]
    thickness = coupon["thicknessM"]
    modulus = coupon["youngsModulusPa"]
    load = coupon["lineLoadNPerM"]
    inertia = width * thickness**3 / 12
    rigidity = modulus * inertia
    force = load * length
    moment = force * length / 2
    benchmark = {
        "tipDeflectionM": load * length**4 / (8 * rigidity),
        "rootStressPa": moment * (thickness / 2) / inertia,
    }
    results = []
    checks = {}
    balance_tol = deck["tolerances"]["balanceRelative"]
    fixed = deck["fixedDofs"]
    for count in deck["meshElements"]:
        size = length / count
        # Cubic Hermite DOF order is displacement and slope at each endpoint.
        stiffness = (
            rigidity
            / size**3
            * np.array(
                [
                    [12, 6 * size, -12, 6 * size],
                    [6 * size, 4 * size**2, -6 * size, 2 * size**2],
                    [-12, -6 * size, 12, -6 * size],
                    [6 * size, 2 * size**2, -6 * size, 4 * size**2],
                ]
            )
        )
        element_load = load * size / 12 * np.array([6, size, 6, -size])
        connectivity = np.arange(count)[:, None] * 2 + np.arange(4)
        ndof = 2 * (count + 1)
        matrix = sparse.coo_matrix(
            (
                np.tile(stiffness.ravel(), count),
                (
                    np.repeat(connectivity, 4, axis=1).ravel(),
                    np.tile(connectivity, (1, 4)).ravel(),
                ),
            ),
            shape=(ndof, ndof),
        ).tocsc()
        rhs = np.zeros(ndof)
        np.add.at(rhs, connectivity.ravel(), np.tile(element_load, count))
        free = np.arange(2, ndof)
        displacement = np.zeros(ndof)
        displacement[free] = sparse.linalg.spsolve(matrix[free, :][:, free], rhs[free])
        residual = matrix @ displacement - rhs
        x = np.linspace(0, length, count + 1)
        # Differentiate the Hermite interpolation twice at the clamped end.
        curvature = np.dot(
            np.array([-6, -4 * size, 6, -2 * size]) / size**2, displacement[:4]
        )
        tip = float(displacement[-2])
        stress = float(abs(modulus * curvature * thickness / 2))
        checks[f"mesh{count}"] = {
            "clampDisplacementM": check(abs(float(displacement[fixed[0]])), 0),
            "clampRotationRad": check(abs(float(displacement[fixed[1]])), 0),
            "forceBalanceRelative": check(
                abs(float(residual[0] + force)) / force, balance_tol
            ),
            "momentBalanceRelative": check(
                abs(float(residual[1] + moment)) / moment, balance_tol
            ),
            "freeForceResidualRelative": check(
                float(np.max(np.abs(residual[2::2]))) / force, balance_tol
            ),
            "freeMomentResidualRelative": check(
                float(np.max(np.abs(residual[3::2]))) / moment, balance_tol
            ),
        }
        results.append(
            {
                "elements": count,
                "nodesM": x.tolist(),
                "elementDofs": connectivity.tolist(),
                "elementStiffness": stiffness.tolist(),
                "elementLoad": element_load.tolist(),
                "assembledLoad": rhs.tolist(),
                "displacement": displacement.tolist(),
                "residual": residual.tolist(),
                "tipDeflectionM": tip,
                "rootStressPa": stress,
                "rootReactionN": float(residual[0]),
                "rootReactionNm": float(residual[1]),
                "benchmarkRelativeError": {
                    "tipDeflectionM": abs(tip - benchmark["tipDeflectionM"])
                    / benchmark["tipDeflectionM"],
                    "rootStressPa": abs(stress - benchmark["rootStressPa"])
                    / benchmark["rootStressPa"],
                },
            }
        )
    previous, finest = results[-2:]
    checks["finestMesh"] = {
        "smallDeflectionRatio": check(
            abs(finest["tipDeflectionM"]) / length, deck["maxTipDeflectionOverLength"]
        ),
    }
    for key, reference in benchmark.items():
        checks["finestMesh"][f"{key}BenchmarkRelative"] = check(
            finest["benchmarkRelativeError"][key],
            deck["tolerances"]["benchmarkRelative"],
        )
        checks["finestMesh"][f"{key}RefinementRelative"] = check(
            abs(finest[key] - previous[key]) / abs(reference),
            deck["tolerances"]["meshRelative"],
        )
    return {
        "analytical": {**benchmark, "rootReactionN": -force, "rootReactionNm": -moment},
        "meshes": results,
    }, checks


def integrate_mission(deck):
    phases = deck["phases"]
    reference = [phase["seconds"] * phase["watts"] / 3600 for phase in phases]
    total_reference = math.fsum(reference)
    levels = []
    for step in deck["timeStepSeconds"]:
        rows = []
        for phase, exact in zip(phases, reference, strict=True):
            duration = phase["seconds"]
            count = max(1, math.ceil(duration / step))
            # Each interval lies entirely within a constant-power phase.
            edges = [index * step for index in range(count)]
            if edges[-1] >= duration:
                edges.pop()
            edges.append(duration)
            energy = [
                (end - start) * phase["watts"] / 3600 for start, end in pairwise(edges)
            ]
            rows.append(
                {
                    "id": phase["id"],
                    "edgesSecondsFromPhaseStart": edges,
                    "intervalEnergyWh": energy,
                    "energyWh": math.fsum(energy),
                    "analyticalEnergyWh": exact,
                }
            )
        levels.append(
            {
                "maxStepSeconds": step,
                "phases": rows,
                "energyWh": math.fsum(row["energyWh"] for row in rows),
            }
        )

    tolerance = deck["tolerances"]["energyAbsoluteWh"]
    checks = {
        "benchmarkAbsoluteWh": check(
            max(abs(level["energyWh"] - total_reference) for level in levels), tolerance
        ),
        "phaseBenchmarkAbsoluteWh": check(
            max(
                abs(row["energyWh"] - row["analyticalEnergyWh"])
                for level in levels
                for row in level["phases"]
            ),
            tolerance,
        ),
        "refinementAbsoluteWh": check(
            max(
                abs(fine["energyWh"] - coarse["energyWh"])
                for coarse, fine in pairwise(levels)
            ),
            tolerance,
        ),
        "phaseRefinementAbsoluteWh": check(
            max(
                abs(fine_row["energyWh"] - coarse_row["energyWh"])
                for coarse, fine in pairwise(levels)
                for coarse_row, fine_row in zip(
                    coarse["phases"], fine["phases"], strict=True
                )
            ),
            tolerance,
        ),
    }
    return {"analyticalEnergyWh": total_reference, "timeSteps": levels}, checks


def write_json(path, value):
    data = json.dumps(value, indent=2, allow_nan=False) + "\n"
    path.write_text(data, encoding="utf-8")


def run(case_path, output):
    try:
        output.mkdir()
    except OSError as exc:
        print(
            f"Output directory must be new and its parent must exist: {exc}",
            file=sys.stderr,
        )
        return 2

    artifacts = {}
    result = {"schemaVersion": 1, "status": "error", "artifacts": artifacts}

    def record(name):
        artifacts[name] = {
            "sha256": hashlib.sha256((output / name).read_bytes()).hexdigest()
        }

    try:
        result["stage"] = "input"
        case_bytes = case_path.read_bytes()
        (output / "case.json").write_bytes(case_bytes)
        record("case.json")

        def unique(pairs):
            result = {}
            for key, value in pairs:
                if key in result:
                    raise ValueError(f"Duplicate input key {key}")
                result[key] = value
            return result

        deck = parse_case(json.loads(case_bytes, object_pairs_hook=unique))
        write_json(output / "solver-input.json", deck)
        record("solver-input.json")

        result["stage"] = "solver"
        import numpy as np
        import scipy
        import scipy.sparse

        result["tools"] = {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "structuralSolver": "scipy.sparse.linalg.spsolve",
            "missionMethod": "piecewise composite midpoint with clipped phase endpoints",
        }
        with (
            warnings.catch_warnings(),
            np.errstate(over="raise", invalid="raise", divide="raise"),
        ):
            warnings.simplefilter("error", scipy.sparse.linalg.MatrixRankWarning)
            structural, structural_checks = solve_structure(deck, np, scipy.sparse)
        write_json(output / "structural-raw.json", structural)
        record("structural-raw.json")

        result["stage"] = "mission"
        mission, mission_checks = integrate_mission(deck)
        write_json(output / "mission-raw.json", mission)
        record("mission-raw.json")

        checks = {"structure": structural_checks, "mission": mission_checks}
        verdicts = [
            c["status"] for group in structural_checks.values() for c in group.values()
        ]
        verdicts.extend(c["status"] for c in mission_checks.values())
        finest = structural["meshes"][-1]
        result.update(
            {
                "stage": "complete",
                "status": "fail" if "fail" in verdicts else "pass",
                "checks": checks,
                "tipDeflectionM": finest["tipDeflectionM"],
                "rootStressPa": finest["rootStressPa"],
                "energyWh": mission["timeSteps"][-1]["energyWh"],
                "scope": "numerical verification of a linear coupon and prescribed phase energy",
                "limitations": [
                    "Coupon assumes a perfectly clamped, prismatic Euler–Bernoulli beam.",
                    "No measured calibration, material allowables, assembly qualification, or dynamic imaging evidence.",
                    "Mission power is prescribed and piecewise constant. Battery and propulsion behavior are outside scope.",
                ],
            }
        )
    except Exception as exc:  # noqa: BLE001 - Publish unexpected worker failures as evidence.
        result["error"] = {"type": type(exc).__name__, "message": str(exc)}
        print(f"{result['stage']}: {type(exc).__name__}: {exc}", file=sys.stderr)

    temporary = output / "result.json.tmp"
    try:
        write_json(temporary, result)
        temporary.replace(output / "result.json")
    except OSError as exc:
        print(f"Cannot publish result.json: {exc}", file=sys.stderr)
        return 2
    return {"pass": 0, "fail": 1, "error": 2}[result["status"]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path)
    parser.add_argument("new_output_dir", type=Path)
    args = parser.parse_args()
    return run(args.case, args.new_output_dir)


if __name__ == "__main__":
    sys.exit(main())
