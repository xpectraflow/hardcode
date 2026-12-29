"""Generate and verify the synthetic civil imaging payload fixture."""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

FIXTURE = "synthetic-civil-imaging-payload"
PARTS = {"frame": "make", "mount": "make", "sensor": "buy"}
LENGTH_TOLERANCE_MM = 1e-5
VOLUME_TOLERANCE_MM3 = 1e-4
WORKER_TIMEOUT_S = 300


def read_json(path):
    from .verify_release import decode_json

    return decode_json(path.read_bytes())


def write_json(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    temporary.replace(path)


def validate_spec(spec):
    def vector(key, size, positive=True):
        value = spec.get(key)
        if (
            not isinstance(value, list)
            or len(value) != size
            or any(
                type(item) not in (int, float)
                or not -100_000 <= item <= 100_000
                or (positive and item <= LENGTH_TOLERANCE_MM)
                for item in value
            )
        ):
            raise ValueError(f"{key} must contain {size} bounded millimetre values")
        return value

    if not isinstance(spec, dict) or spec.get("fixture") != FIXTURE:
        raise ValueError(f"Expected fixture {FIXTURE}")
    frame_x, frame_y, _ = vector("frame_mm", 3)
    opening_x, opening_y = vector("opening_mm", 2)
    mount_x, mount_y, _ = vector("mount_mm", 3)
    vector("sensor_mm", 3)
    pitch_x, pitch_y, diameter = vector("bolt_pattern_mm", 3)
    vector("mount_offset_mm", 3, positive=False)
    vector("sensor_offset_mm", 3, positive=False)
    margin = LENGTH_TOLERANCE_MM
    if min(frame_x - opening_x, frame_y - opening_y) <= 2 * margin:
        raise ValueError("The centered opening must fit inside the frame")
    if min(pitch_x - diameter, pitch_y - diameter) <= 2 * margin:
        raise ValueError("The four bolt holes must be distinct")
    if (
        min(
            frame_x - pitch_x - diameter,
            frame_y - pitch_y - diameter,
            mount_x - pitch_x - diameter,
            mount_y - pitch_y - diameter,
        )
        <= 2 * margin
    ):
        raise ValueError("The bolt pattern must fit inside both outer profiles")
    if pitch_x - diameter <= opening_x + 2 * margin:
        raise ValueError("The bolt holes must fit on the frame's left and right rails")

    rows = spec.get("bom")
    if not isinstance(rows, list) or any(
        not isinstance(row, dict)
        or not isinstance(row.get("part_id"), str)
        or row.get("decision") not in ("make", "buy")
        or type(row.get("quantity")) is not int
        or row["quantity"] < 1
        for row in rows
    ):
        raise ValueError("bom must be a list of part_id, decision and quantity rows")


def check_bom(rows):
    quantities = {part_id: 0 for part_id in PARTS}
    orphan_rows, wrong_decisions = [], []
    for index, row in enumerate(rows):
        part_id = row["part_id"]
        if part_id not in PARTS:
            orphan_rows.append(index)
            continue
        quantities[part_id] += row["quantity"]
        if row["decision"] != PARTS[part_id]:
            wrong_decisions.append(index)
    mismatches = {
        part_id: {"expected": 1, "actual": quantity}
        for part_id, quantity in quantities.items()
        if quantity != 1
    }
    return {
        "status": "fail" if mismatches or orphan_rows or wrong_decisions else "pass",
        "quantity_mismatches": mismatches,
        "orphan_rows": orphan_rows,
        "wrong_decisions": wrong_decisions,
    }


def run(spec_path, output):
    spec = read_json(spec_path)
    validate_spec(spec)
    # Claim the directory exclusively. A rejected attempt remains available for review.
    output.mkdir()
    report = {"fixture": FIXTURE, "status": "error"}
    worker_report_path = output / "worker-report.json"
    try:
        write_json(output / "spec.json", spec)
        write_json(output / "bom.json", spec["bom"])
        report["checks"] = {"bom": check_bom(spec["bom"])}
        command = (
            os.environ.get("FREECAD_CMD")
            or shutil.which("FreeCADCmd")
            or shutil.which("freecadcmd")
        )
        if not command:
            raise RuntimeError("Set FREECAD_CMD to the FreeCAD command-line executable")
        worker = Path(__file__).with_name("assembly_worker.py").resolve()
        with (output / "freecad.log").open("w", encoding="utf-8") as log:
            process = subprocess.run(
                [str(Path(command).resolve()), str(worker)],
                cwd=output,
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                timeout=WORKER_TIMEOUT_S,
                check=False,
            )
        report["freecad_exit_code"] = process.returncode
        if process.returncode or not worker_report_path.is_file():
            raise RuntimeError("FreeCAD did not complete verification. See freecad.log")
        worker_report = read_json(worker_report_path)
        report["freecad_version"] = worker_report["freecad_version"]
        report["tolerances"] = worker_report["tolerances"]
        report["checks"].update(worker_report["checks"])
        report["status"] = (
            "pass"
            if all(check["status"] == "pass" for check in report["checks"].values())
            else "fail"
        )
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        report["error"] = str(error)
    report["artifacts"] = {
        path.relative_to(output).as_posix(): sha256(path)
        for path in sorted(output.rglob("*"))
        if path.is_file()
    }
    write_json(output / "report.json", report)
    return report


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path)
    parser.add_argument("output", type=Path, help="new directory for this attempt")
    args = parser.parse_args()
    try:
        report = run(args.spec, args.output.absolute())
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 2
    print(json.dumps(report, allow_nan=False))
    return {"pass": 0, "fail": 1, "error": 2}[report["status"]]


if __name__ == "__main__":
    sys.exit(main())
