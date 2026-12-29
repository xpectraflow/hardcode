"""Verify and optionally extract a Hardcode engineering-study ZIP using stdlib only."""

import argparse
import hashlib
import json
import math
import re
import shutil
import stat
import sys
import unicodedata
import zlib
from datetime import datetime
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile

SCOPE = "Engineering study only"
METADATA = {"README.md", "trace-matrix.json", "rebuild.json", "replay-stock.json"}
MANIFEST = "manifest.json"
REQUIREMENTS = (
    (
        "SHELF-DEFLECTION",
        "analysis.json",
        "deflection_mm",
        "max_deflection_mm",
        "<=",
        "mm",
        "Tip deflection shall be at most {} mm.",
    ),
    (
        "SHELF-STRESS",
        "analysis.json",
        "stress_mpa",
        "max_stress_mpa",
        "<=",
        "MPa",
        "Root bending stress shall be at most {} MPa.",
    ),
    (
        "SHELF-PRICE",
        "bom.json",
        "price_usd",
        "max_price_usd",
        "<=",
        "USD",
        "Unit cost shall be at most {} USD.",
    ),
    (
        "SHELF-STOCK",
        "bom.json",
        "available",
        None,
        ">=",
        "units",
        "At least one unit shall be available.",
    ),
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate JSON key: {key!r}")
        result[key] = value
    return result


def decode_json(data):
    def invalid_constant(value):
        raise ValueError(f"Invalid JSON value: {value}")

    return json.loads(
        data.decode("utf-8"),
        object_pairs_hook=unique_object,
        parse_constant=invalid_constant,
    )


def encode_json(data):
    return (json.dumps(data, indent=2, sort_keys=True, allow_nan=False) + "\n").encode()


def safe_parts(name):
    parts = name.split("/")
    for part in parts:
        stem = part.split(".")[0].rstrip().upper()
        require(
            part not in ("", ".", "..")
            and not part.endswith((" ", "."))
            and not any(
                c in '\\:*?"<>|' or unicodedata.category(c) in {"Cc", "Cf", "Cs"}
                for c in part
            )
            and not re.fullmatch(
                r"CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9\u00b9\u00b2\u00b3]",
                stem,
            ),
            f"Unsafe path: {name!r}",
        )
    return parts


def zip_members(archive):
    entries = {}
    paths = {}
    for member in archive.infolist():
        directory = member.is_dir()
        name = member.orig_filename
        require(name == member.filename, f"Unsafe ZIP member: {name!r}")
        parts = safe_parts(name.removesuffix("/") if directory else name)
        require(name not in entries, f"Duplicate ZIP member: {name!r}")
        permissions = stat.S_IFMT(member.external_attr >> 16)
        expected = stat.S_IFDIR if directory else stat.S_IFREG
        require(
            permissions in (0, expected)
            and not (member.external_attr & 0x400)
            and (directory or not (member.external_attr & 0x10))
            and member.compress_type in (ZIP_STORED, ZIP_DEFLATED)
            and not (member.flag_bits & 1),
            f"Unsupported ZIP member: {name!r}",
        )
        require(
            not directory or member.file_size == 0,
            f"Nonempty directory entry: {name!r}",
        )
        for depth in range(1, len(parts) + 1):
            exact = "/".join(parts[:depth])
            alias = unicodedata.normalize("NFC", exact).casefold()
            record = (exact, directory or depth < len(parts))
            require(
                paths.setdefault(alias, record) == record, f"Colliding path: {name!r}"
            )
        entries[name] = member
    return entries


def digests(archive, entries):
    result = {}
    for name, member in entries.items():
        if name != MANIFEST:
            with archive.open(member) as stream:
                result[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    return result


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def requirement_statements(data, spec):
    lines = data.decode("utf-8").strip().splitlines()
    require(
        lines[:2] == ["[DOCUMENT]", "TITLE: Shelf requirements"],
        "Invalid shelf requirements document",
    )
    lines = [line for line in lines[2:] if line]
    require(len(lines) == 3 * len(REQUIREMENTS), "Missing or extra shelf requirements")
    statements = {}
    for offset in range(0, len(lines), 3):
        section, uid, text = lines[offset : offset + 3]
        require(
            section == "[REQUIREMENT]"
            and uid.startswith("UID: ")
            and text.startswith("STATEMENT: "),
            "Malformed shelf requirement",
        )
        key = uid[5:]
        require(key not in statements, f"Duplicate shelf requirement: {key}")
        statements[key] = text[11:]
    for key, _, _, limit_field, _, _, template in REQUIREMENTS:
        text = statements.get(key, "")
        if limit_field:
            prefix, suffix = template.split("{}")
            match = re.fullmatch(
                re.escape(prefix) + r"([0-9.eE+-]+)" + re.escape(suffix), text
            )
            require(
                match and float(match[1]) == spec[limit_field],
                f"Requirement disagrees with the specification: {key}",
            )
        else:
            require(text == template, f"Missing or changed requirement: {key}")
    return statements


def validate_events(data, attempts, feedbacks):
    events = [decode_json(line) for line in data.splitlines()]
    require(len(events) == 3 * len(attempts), "Missing or extra shelf events")
    times = [datetime.fromisoformat(event["time"]) for event in events]
    require(
        all(time.tzinfo is not None for time in times) and times == sorted(times),
        "Invalid shelf event timestamps",
    )
    for index, attempt in enumerate(attempts):
        design, evaluate, verdict = events[3 * index : 3 * index + 3]
        for event in (design, evaluate, verdict):
            require(
                type(event["revision"]) is int
                and event["revision"] == attempt["revision"],
                "Shelf event revision disagrees with state",
            )
        require(
            (design["from"], design["to"], design["action"])
            == ("systems", "cad", "design")
            and design["sku"] == attempt["sku"]
            and design["feedback"] == (feedbacks[index - 1] if index else [])
            and (evaluate["from"], evaluate["to"], evaluate["action"])
            == ("cad", ["analysis", "procurement"], "evaluate")
            and evaluate["step_sha256"] == attempt["step_sha256"]
            and (verdict["from"], verdict["to"], verdict["action"])
            == ("verification", "systems", "rework" if feedbacks[index] else "review")
            and all(
                verdict[key] == attempt[key] for key in ("sku", "step_sha256", "checks")
            )
            and all(type(value) is bool for value in verdict["checks"].values()),
            f"Stale or inconsistent shelf events for revision {attempt['revision']}",
        )


def shelf_trace(archive, hashes):
    def read(name):
        path = f"shelf/{name}"
        require(path in hashes, f"Missing shelf evidence: {path}")
        return archive.read(path)

    def record(name):
        return decode_json(read(name))

    state = record("state.json")
    status = state["status"]
    require(
        status in ("awaiting_review", "exhausted"),
        f"Stale or incomplete shelf run: {status!r}",
    )
    require(
        isinstance(state["id"], str) and re.fullmatch(r"[0-9a-f]{32}", state["id"]),
        "Invalid shelf run ID",
    )
    cad = state["cad"]
    require(
        cad in ("freecad", "build123d")
        and state["solver"] == "beam"
        and state["inventory"] in ("Catalog", "Odoo"),
        "Unsupported shelf providers",
    )

    frozen = {}
    for key, value in state["hashes"].items():
        name = "shelf/" + key.replace("\\", "/")
        safe_parts(name)
        require(name not in frozen, f"Duplicate shelf hash path: {name}")
        require(
            hashes.get(name) == value, f"Missing or modified shelf evidence: {name}"
        )
        frozen[name] = value
    controls = {"shelf/state.json", "shelf/events.jsonl"}
    if "shelf/decision.json" in hashes:
        controls.add("shelf/decision.json")
    require(
        {name for name in hashes if name.startswith("shelf/")}
        == frozen.keys() | controls,
        "Untracked shelf evidence or missing state/event log",
    )
    require(not frozen.keys() & controls, "Unexpected shelf control file in run hashes")

    spec = record("spec.json")
    sizes = [spec["length_mm"], spec["width_mm"], *spec["thicknesses_mm"]]
    require(
        all(type(value) is int and value > 0 for value in sizes),
        "Invalid shelf dimensions",
    )
    for key in ("tip_load_n", "max_deflection_mm", "max_stress_mpa", "max_price_usd"):
        require(
            number(spec[key]) and spec[key] > 0, f"Invalid shelf specification: {key}"
        )
    statements = requirement_statements(read("requirements.sdoc"), spec)
    thicknesses = list(dict.fromkeys(spec["thicknesses_mm"]))
    if state.get("objective") == "lightest":
        require(thicknesses == sorted(thicknesses), "M4 must check lighter stock first")
    attempts = state["attempts"]
    require(
        isinstance(attempts, list) and 0 < len(attempts) <= len(thicknesses),
        "Invalid shelf revision count",
    )
    required = {"shelf/spec.json", "shelf/requirements.sdoc"}
    rows = []
    feedbacks = []
    stock_snapshot = {}
    for revision, attempt in enumerate(attempts, 1):
        folder = f"rev-{revision}"
        files = {
            "plate.json",
            "plate.step",
            "geometry.json",
            "preview.stl",
            "analysis.json",
            "bom.json",
        }
        if cad == "freecad":
            files.update(("plate.FCStd", "freecad.log"))
            if f"shelf/{folder}/inspection.json" in frozen:
                files.add("inspection.json")
        artifacts = {name: f"shelf/{folder}/{name}" for name in files}
        required.update(artifacts.values())
        for path in artifacts.values():
            require(path in frozen, f"Missing frozen shelf evidence: {path}")
        sha = hashes[artifacts["plate.step"]]
        plate = record(f"{folder}/plate.json")
        dims = [plate[key] for key in ("length", "width", "thickness")]
        sku = "AL-" + "x".join(map(str, dims))
        require(
            type(attempt["revision"]) is int
            and attempt["revision"] == revision
            and attempt["sku"] == sku
            and attempt["step_sha256"] == sha
            and dims == sizes[:2] + [thicknesses[revision - 1]],
            f"Stale shelf revision: {folder}",
        )
        geometry = record(f"{folder}/geometry.json")
        analysis = record(f"{folder}/analysis.json")
        bom = record(f"{folder}/bom.json")
        for name, raw in (("geometry", geometry), ("analysis", analysis), ("bom", bom)):
            require(raw["step_sha256"] == sha, f"Stale {name} STEP digest: {folder}")
        if "inspection.json" in artifacts:
            inspection = record(f"{folder}/inspection.json")
            require(
                all(
                    inspection[key] == geometry[key]
                    for key in ("extents_mm", "volume_mm3")
                ),
                f"Inspection disagrees with geometry: {folder}",
            )
        extents = geometry["extents_mm"]
        volume = geometry["volume_mm3"]
        require(
            len(extents) == 3
            and all(
                number(value) and math.isclose(value, dim, abs_tol=1e-5)
                for value, dim in zip(extents, dims)
            )
            and number(volume)
            and math.isclose(volume, math.prod(dims), rel_tol=1e-7),
            f"Geometry disagrees with plate inputs: {folder}",
        )
        require(
            bom["sku"] == sku and bom["quantity"] == 1,
            f"BOM disagrees with plate: {folder}",
        )
        # Closed-form cantilever check independent of the numerical worker.
        length, width, thickness = dims
        load = spec["tip_load_n"]
        expected_deflection = 4 * load * length**3 / (69000 * width * thickness**3)
        expected_stress = 6 * load * length / (width * thickness**2)
        for field, calculated in (
            ("deflection_mm", expected_deflection),
            ("stress_mpa", expected_stress),
        ):
            require(
                number(analysis[field])
                and math.isclose(analysis[field], calculated, rel_tol=1e-7),
                f"Beam {field} disagrees with load and geometry: {folder}",
            )
        stock = bom["stock"]
        if stock is not None:
            stock_snapshot[sku] = {
                key: stock[key] for key in ("available", "price_usd")
            }

        checks = {}
        for uid, filename, field, limit_field, operator, unit, _ in REQUIREMENTS:
            raw = analysis if filename == "analysis.json" else stock
            value = raw[field] if raw is not None else None
            limit = spec[limit_field] if limit_field else 1
            passed = False
            if raw is not None:
                require(
                    number(value)
                    and (value >= 0 if field == "available" else value > 0),
                    f"Invalid measurement for {uid}: {folder}",
                )
                passed = value <= limit if operator == "<=" else value >= limit
            checks[uid] = passed
            rows.append(
                {
                    "revision": revision,
                    "sku": sku,
                    "requirement_id": uid,
                    "requirement": {
                        "path": "shelf/requirements.sdoc",
                        "statement": statements[uid],
                    },
                    "criterion": {"operator": operator, "limit": limit, "unit": unit},
                    "inputs": {
                        "spec": "shelf/spec.json",
                        "plate": artifacts["plate.json"],
                    },
                    "cad": {
                        key: path
                        for key, path in artifacts.items()
                        if key not in {"analysis.json", "bom.json", "plate.json"}
                    },
                    "step_sha256": sha,
                    "measurement": {
                        "path": artifacts[filename],
                        "value": value,
                        "field": field
                        if filename == "analysis.json"
                        else f"stock.{field}",
                    },
                    "verdict": "pass"
                    if passed
                    else "unknown"
                    if raw is None
                    else "fail",
                }
            )
        require(
            set(attempt["checks"]) == set(checks)
            and all(attempt["checks"][key] is value for key, value in checks.items()),
            f"Shelf verdict disagrees with raw evidence: {folder}",
        )
        feedbacks.append([key for key, passed in checks.items() if not passed])

    require(required <= frozen.keys(), "Missing required frozen evidence")
    revisions = {f"rev-{revision}" for revision in range(1, len(attempts) + 1)}
    require(
        all(path in required or path.split("/")[1] in revisions for path in frozen),
        "Frozen evidence outside recorded shelf revisions",
    )
    require(
        all(feedbacks[:-1])
        and bool(feedbacks[-1]) == (status == "exhausted")
        and (status != "exhausted" or len(attempts) == len(thicknesses)),
        "Shelf status disagrees with revision verdicts",
    )
    validate_events(read("events.jsonl"), attempts, feedbacks)
    decision = None
    if "shelf/decision.json" in hashes:
        decision = record("decision.json")
        require(
            status == "awaiting_review"
            and decision.get("run_id") == state["id"]
            and decision.get("state_sha256") == hashes["shelf/state.json"]
            and type(decision["revision"]) is int
            and decision["status"] in ("accepted", "rejected")
            and decision["revision"] == len(attempts)
            and decision["reason"].strip(),
            "Stale or invalid shelf review decision",
        )
    return (
        {
            "scope": SCOPE,
            "run_id": state["id"],
            "run_status": status,
            "decision": "shelf/decision.json" if decision else None,
            "rows": rows,
        },
        stock_snapshot,
        state,
    )


def replay_instructions(commit, driver, state, archive):
    require(
        isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit),
        "Invalid rebuild commit",
    )
    require(driver in ("python", "node"), "Invalid rebuild driver")
    cad = state["cad"]
    argv = (
        ["node", "src/main.ts"]
        if driver == "node"
        else ["uv", "run", "--locked", "python", "-m", "hardcode"]
    )
    version = None
    if cad == "freecad":
        log = archive.read("shelf/rev-1/freecad.log").decode(errors="replace")
        match = re.search(r"(?m)^FreeCAD [^\r\n]+", log)
        version = match[0] if match else None
    return {
        "source_commit": commit,
        "source_commit_role": "Rebuild recipe checkout. The original run did not record a generation commit.",
        "driver": driver,
        "setup_argv": [
            ["git", "checkout", "--detach", commit],
            ["uv", "sync", "--locked", "--python", "3.12"],
        ]
        + ([["npm", "ci"]] if driver == "node" else []),
        "working_directory": "Hardcode checkout",
        "environment": {
            "HARDCODE_RUNS": "Absolute path to a fresh run directory",
            "HARDCODE_STOCK": "Absolute path to extracted replay-stock.json",
            **(
                {"FREECAD_CMD": "Absolute path to the FreeCAD command-line executable"}
                if cad == "freecad"
                else {}
            ),
        },
        "recorded_freecad_version": version,
        "original_inventory_provider": state["inventory"],
        "replay_inventory": "Catalog snapshot of the stock observations used by the archived revisions",
        "run_argv": argv
        + [
            "run",
            "<absolute path to extracted shelf/spec.json>",
            "--cad",
            cad,
            "--inventory",
            "catalog",
        ],
        "comparison": (
            "Compare revision inputs, requirement verdicts and SKU/stock observations. "
            "Check one valid solid, extents within 1e-5 mm absolute, volume within 1e-7 relative, "
            "and beam results within 1e-7 relative. Rebuilt STEP digests may differ with export metadata."
        ),
    }


def verify_study(archive, hashes, shelf):
    """Cross-check the integrated study even when a new ZIP manifest was just made."""
    if not any(
        name.startswith(
            (
                "study/assembly/",
                "study/trials/",
                "study/summary.json",
                "study/simulation/",
                "study/brief.json",
            )
        )
        for name in hashes
    ):
        return

    def read(path):
        return decode_json(archive.read("study/" + path + ".json"))

    def check_files(folder, files, required):
        require(required <= files.keys(), f"Incomplete {folder} evidence list")
        for name, digest in files.items():
            require(
                hashes.get(f"study/{folder}/{name}") == digest,
                f"Missing or changed {folder}/{name}",
            )

    summary = read("summary")
    brief = read("brief")
    cards = {c["field"]: c["value"] for c in brief["cards"]}
    require(
        summary["status"] == "study_only"
        and summary["brief"] == brief["digest"] == brief["confirmation"]["digest"]
        and brief["confirmation"]["mode"] == "confirmed"
        and not brief["blockers"]
        and not brief["conflicts"],
        "Inconsistent confirmed brief",
    )

    assembly = read("assembly/report")
    require(
        assembly == read("assembly-receipt")
        and assembly["status"] == summary["assembly"] == "pass",
        "Assembly receipt disagrees",
    )
    attachments = {
        "drawings/frame.svg",
        "drawings/mount.svg",
        "parts/frame.step",
        "parts/mount.step",
    }
    check_files(
        "assembly",
        assembly["artifacts"],
        attachments
        | {
            "assembly.FCStd",
            "assembly.step",
            "preview.stl",
            "bom.json",
            "parts/sensor.step",
            "spec.json",
        },
    )
    require(
        read("assembly/bom") == read("assembly/spec")["bom"], "Conflicting assembly BOM"
    )
    require(
        all(
            hashes["study/assembly/assembly.step"]
            != hashes[f"study/assembly/parts/{part}.step"]
            for part in ("frame", "mount", "sensor")
        ),
        "Assembly STEP duplicates a single part",
    )
    simulation = read("simulation/result")
    require(
        simulation == read("simulation-receipt") and simulation["status"] == "pass",
        "Simulation receipt disagrees",
    )
    check_files(
        "simulation",
        {name: meta["sha256"] for name, meta in simulation["artifacts"].items()},
        {"solver-input.json", "case.json", "mission-raw.json", "structural-raw.json"},
    )
    budget = read("budget-receipt")
    require(
        budget.get("inputSha256") == hashes["study/budget-input.json"],
        "Budget input digest mismatch",
    )
    case = read("case")
    oracle = read("verification-receipt")
    require(
        case["stepSha256"]
        == oracle["stepSha256"]
        == hashes["study/plate.step"]
        == hashes["study/assembly/parts/mount.step"],
        "Stale mount reference",
    )
    selected = [
        c
        for c in budget["candidates"]
        if c["id"] == summary["preferred"] == budget["preferred"]
    ]
    require(
        len(selected) == 1
        and all(selected[0][k] == v for k, v in case.items() if k != "stepSha256")
        and case["passed"] is True
        and oracle["passed"] is True,
        "Budget selection disagrees",
    )
    require(
        read("simulation/case") == read("simulation-input")
        and read("simulation-input")["phases"] == case["phases"],
        "Simulation inputs disagree",
    )
    energy = math.fsum(p["watts"] * p["seconds"] / 3600 for p in case["phases"])
    for value in (
        summary["energyWh"],
        case["energyWh"],
        simulation["energyWh"],
        read("simulation/mission-raw")["analyticalEnergyWh"],
        float(oracle["energyWh"]),
    ):
        require(
            math.isclose(energy, value, rel_tol=0, abs_tol=1e-8),
            "Mission energy disagrees",
        )
    raw = read("simulation/mission-raw")
    solver = read("simulation/solver-input")
    inputs = read("simulation-input")
    dt = inputs.pop("timeStepSeconds")
    require(
        all(solver[k] == v for k, v in inputs.items())
        and solver["timeStepSeconds"]
        == [dt, dt / 2, dt / 4]
        == [row["maxStepSeconds"] for row in raw["timeSteps"]]
        and solver["fixedDofs"] == [0, 1],
        "Solver boundary or input mismatch",
    )
    meshes = read("simulation/structural-raw")["meshes"]
    require(
        [m["elements"] for m in meshes] == solver["meshElements"]
        and len(meshes) >= 2
        and meshes[-1]["displacement"][-2]
        == meshes[-1]["tipDeflectionM"]
        == simulation["tipDeflectionM"]
        and meshes[-1]["rootStressPa"] == simulation["rootStressPa"],
        "Coupon raw output disagrees",
    )
    require(len(raw["timeSteps"]) >= 2, "Missing mission refinement")
    for step in raw["timeSteps"]:
        require(
            math.isclose(step["energyWh"], energy, rel_tol=0, abs_tol=1e-8),
            "Refined energy disagrees",
        )
        for phase, measurement in zip(case["phases"], step["phases"], strict=True):
            edges = measurement["edgesSecondsFromPhaseStart"]
            require(
                phase["id"] == measurement["id"]
                and edges[0] == 0
                and edges[-1] == phase["seconds"]
                and math.isclose(
                    measurement["energyWh"],
                    math.fsum(measurement["intervalEnergyWh"]),
                    rel_tol=0,
                    abs_tol=1e-8,
                ),
                "Phase total disagrees",
            )
            for start, end, amount in zip(
                edges[:-1], edges[1:], measurement["intervalEnergyWh"], strict=True
            ):
                require(
                    0 < end - start <= step["maxStepSeconds"] + 1e-8
                    and math.isclose(
                        amount,
                        (end - start) * phase["watts"] / 3600,
                        rel_tol=0,
                        abs_tol=1e-8,
                    ),
                    "Interval energy disagrees",
                )
    scenario = read("budget-input")["scenario"]
    for key, field in (
        ("payload_kg", "payloadMass"),
        ("hours", "duration"),
        ("distance_km", "routeDistance"),
    ):
        require(
            scenario[key] == cards[field]["min"] == cards[field]["max"],
            f"Brief and {key} disagree",
        )
    sourcing = read("sourcing-receipt")
    require(
        sourcing.get("inputSha256")
        == {
            name: hashes["study/" + name]
            for name in (
                "fixture-offers.json",
                "fixture-request.json",
                "manufacturer-snapshot.json",
            )
        },
        "Sourcing input digest mismatch",
    )
    matches = [
        row
        for row in sourcing["comparison"]["cities"]
        if row["destination"]["city"] == cards["shipCity"]
        and row["destination"]["pin"] == cards["shipPin"]
    ]
    require(
        matches == [sourcing["selected"]]
        and matches[0]["cheapestOfferIds"] == summary["fixtureOffers"]
        and sourcing["comparison"]["mode"] == "fixture",
        "Sourcing selection disagrees",
    )
    report = read("manufacturing/report")
    packet = read("manufacturing/supplier-packet/packet")
    require(
        report == read("manufacturing-receipt")
        and report["status"] == summary["manufacturing"]
        and report["city"]
        == packet["destination"]["city"]
        == cards["assemblyCity"]
        == summary["assemblyCity"]
        and read("sourcing-receipt")["destination"]
        == cards["shipCity"]
        == summary["shipCity"],
        "Supplier routing or status disagrees",
    )
    require(
        packet["assembly_report_sha256"] == hashes["study/assembly/report.json"],
        "Stale supplier packet",
    )
    draft = report["status"] == "shortlisted"
    rfq = "supplier-packet/UNSENT-rfq.md"
    require(
        report["status"] in ("shortlisted", "gaps")
        and report["rfq"] == (rfq if draft else None)
        and packet["rfq"]
        == ({"status": "UNSENT", "file": "UNSENT-rfq.md"} if draft else None)
        and ("study/manufacturing/" + rfq in hashes) == draft,
        "RFQ disagrees with supplier status",
    )
    check_files(
        "manufacturing",
        report["artifacts"],
        {"supplier-packet/packet.json"} | ({rfq} if draft else set()),
    )
    check_files(
        "manufacturing/supplier-packet", packet["attachment_sha256"], attachments
    )
    check_files("assembly", packet["attachment_sha256"], attachments)
    pilot = read("plate-receipt")
    require(
        pilot == read("planning/summary")
        and pilot["mode"] == summary["mode"]
        and pilot["status"] == summary["plate"] == "awaiting_review"
        and pilot["receipts"],
        "Plate history disagrees",
    )
    provider = {"live": "codex", "replay": "recording"}[pilot["mode"]]
    spec = read("planning/spec")
    available = list(spec["thicknesses_mm"])
    require(
        [r["proposal"] for r in pilot["receipts"]]
        == read("planning/proposals")["proposals"],
        "Planner history disagrees",
    )
    for i, receipt in enumerate(pilot["receipts"], 1):
        request = read(f"planning/{i}-request")
        require(
            request["mode"] == pilot["mode"]
            and request["input"]
            == {
                "spec": spec,
                "remaining": available,
                "receipts": pilot["receipts"][: i - 1],
            }
            and read(f"planning/{i}") == receipt["proposal"],
            "Planner inputs or response disagree",
        )
        thickness = receipt["proposal"]["thickness_mm"]
        available.remove(thickness)
        require(
            read(f"trials/{i}/spec") == {**spec, "thicknesses_mm": [thickness]},
            "Trial specification changed",
        )
        prefix = f"study/trials/{i}/"
        trial_files = {
            "shelf/" + k[len(prefix) :]: v
            for k, v in hashes.items()
            if k.startswith(prefix)
        }

        class Trial:
            def read(self, name, prefix=prefix):
                return archive.read(prefix + name.removeprefix("shelf/"))

        _, _, trial = shelf_trace(Trial(), trial_files)
        require(
            receipt == read(f"planning/{i}-receipt")
            and receipt["provider"] == provider
            and receipt["mode"] == pilot["mode"]
            and trial["id"] == receipt["runId"]
            and trial["status"] == receipt["status"]
            and len(trial["attempts"]) == 1
            and all(receipt["result"][k] == v for k, v in trial["attempts"][0].items())
            and receipt["result"]["analysis"] == read(f"trials/{i}/rev-1/analysis")
            and [receipt["proposal"]["thickness_mm"]]
            == read(f"trials/{i}/spec")["thicknesses_mm"],
            f"Trial {i} disagrees with planning receipt",
        )
    require(trial == shelf, "Final trial differs from shelf trace")


def verify(archive):
    entries = zip_members(archive)
    require(MANIFEST in entries, "Missing manifest.json")
    manifest_bytes = archive.read(MANIFEST)
    manifest = decode_json(manifest_bytes)
    require(
        type(manifest["format"]) is int
        and manifest["format"] == 1
        and manifest["scope"] == SCOPE,
        "Unsupported package format or scope",
    )
    expected = manifest["sha256"]
    require(
        expected.keys() == entries.keys() - {MANIFEST},
        "ZIP entries differ from manifest",
    )
    for name in expected:
        require(
            name in METADATA or name.startswith(("shelf/", "study/")),
            f"Unexpected package entry: {name!r}",
        )
        require(
            not entries[name].is_dir() or name.startswith("study/"),
            f"Unexpected package directory: {name!r}",
        )
    require(METADATA <= expected.keys(), "Missing package metadata")
    actual = digests(archive, entries)
    for name, digest in actual.items():
        require(expected[name] == digest, f"Checksum mismatch: {name}")
    trace, stock, state = shelf_trace(archive, actual)
    verify_study(archive, actual, state)
    require(
        encode_json(trace) == archive.read("trace-matrix.json"),
        "Trace matrix disagrees with shelf evidence",
    )
    require(
        encode_json(stock) == archive.read("replay-stock.json"),
        "Replay stock disagrees with shelf evidence",
    )
    rebuild = decode_json(archive.read("rebuild.json"))
    require(
        rebuild
        == replay_instructions(
            rebuild["source_commit"], rebuild["driver"], state, archive
        ),
        "Rebuild instructions disagree with package evidence",
    )
    return entries, {**actual, MANIFEST: hashlib.sha256(manifest_bytes).hexdigest()}


def extract(archive, entries, hashes, destination):
    destination.mkdir(mode=0o700)
    try:
        for name, member in entries.items():
            target = destination.joinpath(*name.rstrip("/").split("/"))
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
                with target.open("rb") as output:
                    require(
                        hashlib.file_digest(output, "sha256").hexdigest()
                        == hashes[name],
                        f"Digest changed while extracting: {name}",
                    )
    except BaseException:
        shutil.rmtree(destination)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--extract", type=Path, metavar="NEW_FOLDER")
    args = parser.parse_args()
    try:
        with ZipFile(args.zip) as archive:
            entries, hashes = verify(archive)
            if args.extract is not None:
                extract(archive, entries, hashes, args.extract)
    except (
        BadZipFile,
        OSError,
        ValueError,
        LookupError,
        AttributeError,
        TypeError,
        RuntimeError,
        OverflowError,
        EOFError,
        zlib.error,
    ) as exc:
        print(f"Verification failed: {exc}", file=sys.stderr)
        return 1
    print(f"Verified {len(entries)} entries. {SCOPE}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
