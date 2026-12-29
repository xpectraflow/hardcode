"""Screen the synthetic T09 assembly for CNC fabrication and write local RFQ drafts."""

import argparse
import hashlib
import itertools
import json
import math
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

from .assembly import check_bom

FIXTURE = "synthetic-civil-imaging-payload"
PARTS = {"frame": "make", "mount": "make", "sensor": "buy"}
MADE = ("frame", "mount")
ATTACHMENTS = tuple(
    path for part in MADE for path in (f"drawings/{part}.svg", f"parts/{part}.step")
)
ASSEMBLY_FILES = (
    "spec.json",
    "bom.json",
    *ATTACHMENTS,
    "parts/sensor.step",
    "assembly.FCStd",
    "assembly.step",
    "preview.stl",
    "freecad.log",
    "worker-report.json",
)
WORKER_CHECKS = ("native", "step", "interference", "mount_alignment", "sensor_seating")
SUPPLIERS = (
    Path(__file__).resolve().parents[1] / "examples" / "factory" / "suppliers.json"
)
SVG = "{http://www.w3.org/2000/svg}"
SVG_ATTRIBUTES = {
    "svg": {"width", "height", "viewBox"},
    "rect": {"x", "y", "width", "height", "fill"},
    "title": set(),
    "g": {"stroke", "fill", "font-family", "font-size"},
    "path": {"d"},
    "circle": {"cx", "cy", "r"},
    "text": {"x", "y"},
}

# Proposed quote assumptions for the synthetic fixture.
QUOTE_SPEC = {
    "process": "CNC milling and through drilling from plate",
    "material_family": "aluminium",
    "material_grade": "6061-T6 plate",
    "general_plus_minus_mm": 0.10,
    "bore_diameter_and_xy_plus_minus_mm": 0.05,
    "finish": "As-machined, deburr all edges. State achievable surface roughness.",
    "inspection": "Provide material certificate and first-article dimensional report.",
    "blank_allowance_xyz_mm": [2, 2, 1],
    "setup_allowance_xyz_mm": [20, 20, 30],
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load_object(data):
    result = json.loads(data.decode("utf-8"))
    if not isinstance(result, dict):
        raise TypeError("expected a JSON object")
    return result


def read_artifact(root, relative_path):
    path = root / relative_path
    if not path.resolve().is_relative_to(root):
        raise ValueError("artifact resolves outside assembly directory")
    data = path.read_bytes()
    if not data:
        raise ValueError("artifact is empty")
    return data


def dimensions(spec, field, size):
    values = spec.get(field)
    if (
        not isinstance(values, list)
        or len(values) != size
        or any(
            type(value) not in (int, float) or not 0 < value <= 100_000
            for value in values
        )
    ):
        raise ValueError(f"{field} must contain {size} positive dimensions in mm")
    return values


def check_drawing(data, part, spec):
    width, height, thickness = dimensions(spec, f"{part}_mm", 3)
    pitch_x, pitch_y, diameter = dimensions(spec, "bolt_pattern_mm", 3)
    if b"<!" in data or b"<?" in data:
        raise ValueError("unexpected SVG declarations")
    drawing = ElementTree.fromstring(data.decode("utf-8"))
    for element in drawing.iter():
        allowed = SVG_ATTRIBUTES.get(element.tag.removeprefix(SVG))
        if (
            not element.tag.startswith(SVG)
            or allowed is None
            or element.attrib.keys() - allowed
            or any(
                "url(" in value.lower() or "\\" in value
                for value in element.attrib.values()
            )
        ):
            raise ValueError("unexpected drawing element or attribute")

    scale = min(400 / width, 160 / height)
    w, h = width * scale, height * scale
    rects = [(45, 60, w, h)]
    if part == "frame":
        ox, oy = dimensions(spec, "opening_mm", 2)
        rects.append(
            (
                45 + (w - ox * scale) / 2,
                60 + (h - oy * scale) / 2,
                ox * scale,
                oy * scale,
            )
        )
    circles = [
        (
            45 + (width + dx * pitch_x) * scale / 2,
            60 + (height - dy * pitch_y) * scale / 2,
            diameter * scale / 2,
        )
        for dx, dy in itertools.product((-1, 1), repeat=2)
    ]

    def matches(nodes, fields, expected):
        return len(nodes) == len(expected) and all(
            math.isclose(float(node.get(field, "nan")), value, rel_tol=0, abs_tol=1e-6)
            for node, row in zip(nodes, expected, strict=True)
            for field, value in zip(fields, row, strict=True)
        )

    if (
        drawing.get("viewBox") != "0 0 640 395"
        or not matches(
            list(drawing.iter(SVG + "rect"))[1:], ("x", "y", "width", "height"), rects
        )
        or not matches(list(drawing.iter(SVG + "circle")), ("cx", "cy", "r"), circles)
    ):
        raise ValueError("drawing geometry disagrees with assembly spec")

    labels = [element.text for element in drawing.iter(SVG + "text")]
    expected = [
        f"{part} · top view",
        f"{width:g} mm",
        f"{height:g} mm",
        f"Thickness {thickness:g} mm",
        "Hole locations in mm from lower-left of top view (X, Y, diameter)",
    ]
    if part == "frame":
        opening_x, opening_y = dimensions(spec, "opening_mm", 2)
        expected.append(f"Centered opening {opening_x:g} × {opening_y:g} mm")
    for index, (dx, dy) in enumerate(itertools.product((-1, 1), repeat=2), 1):
        x, y = (width + dx * pitch_x) / 2, (height + dy * pitch_y) / 2
        expected.extend((str(index), f"{index}. ({x:g}, {y:g}, Ø{diameter:g})"))
    if (
        drawing.tag != SVG + "svg"
        or drawing.findtext(SVG + "title") != f"{part} dimensions"
        or len(list(drawing.iter(SVG + "circle"))) != 4
        or labels != expected
    ):
        raise ValueError(
            "SVG nominal dimensions or bore callouts disagree with assembly spec"
        )


def verify_assembly(root, report):
    gaps = report["gaps"]
    try:
        source = read_artifact(root, "report.json")
        assembly = load_object(source)
    except (OSError, TypeError, ValueError) as error:
        gaps.append({"path": "report.json", "reason": str(error)})
        return None

    report["assembly"] = {
        "report_sha256": digest(source),
        "status": assembly.get("status")
        if isinstance(assembly.get("status"), str)
        else None,
    }
    checks = assembly.get("checks")
    if (
        assembly.get("fixture") != FIXTURE
        or assembly.get("status") != "pass"
        or type(assembly.get("freecad_exit_code")) is not int
        or assembly["freecad_exit_code"] != 0
        or not isinstance(checks, dict)
        or any(
            not isinstance(check, dict) or check.get("status") != "pass"
            for check in checks.values()
        )
        or not {*WORKER_CHECKS, "bom"}.issubset(checks)
    ):
        gaps.append(
            {"path": "report.json", "reason": "required T09 checks did not pass"}
        )

    hashes = assembly.get("artifacts")
    if not isinstance(hashes, dict):
        gaps.append(
            {"path": "report.json", "reason": "missing assembly artifact manifest"}
        )
        return None
    if hashes.keys() - set(ASSEMBLY_FILES):
        gaps.append(
            {"path": "report.json", "reason": "unexpected paths in assembly manifest"}
        )
    files = {}
    for path in ASSEMBLY_FILES:
        try:
            data = read_artifact(root, path)
            if digest(data) != hashes.get(path):
                raise ValueError("missing digest or SHA-256 mismatch")
            files[path] = data
        except (OSError, ValueError) as error:
            gaps.append({"path": path, "reason": str(error)})
    if gaps:
        return None

    try:
        worker = load_object(files["worker-report.json"])
        if any(
            worker.get(field) != assembly.get(field)
            for field in ("freecad_version", "tolerances")
        ) or worker.get("checks") != {name: checks[name] for name in WORKER_CHECKS}:
            raise ValueError("worker verification disagrees with report.json")
        spec = load_object(files["spec.json"])
        if spec.get("fixture") != FIXTURE:
            raise ValueError("unexpected assembly fixture")
        bom = json.loads(files["bom.json"].decode("utf-8"))
        expected = [
            {"part_id": part, "decision": decision, "quantity": 1}
            for part, decision in PARTS.items()
        ]
        if (
            not isinstance(bom, list)
            or len(bom) != len(expected)
            or any(
                not isinstance(row, dict) or type(row.get("quantity")) is not int
                for row in bom
            )
            or any(row not in bom for row in expected)
            or spec.get("bom") != bom
        ):
            raise ValueError(
                "BOM must agree with spec.json and have one row per fixture part"
            )
    except (KeyError, TypeError, ValueError) as error:
        gaps.append(
            {"path": "spec.json / bom.json / worker-report.json", "reason": str(error)}
        )
        return None

    if checks["bom"] != check_bom(bom):
        gaps.append(
            {
                "path": "report.json",
                "reason": "reported BOM check disagrees with bom.json",
            }
        )
        return None

    for part in MADE:
        path = f"drawings/{part}.svg"
        try:
            check_drawing(files[path], part, spec)
        except (ElementTree.ParseError, ValueError) as error:
            gaps.append({"path": path, "reason": str(error)})
    if gaps:
        return None
    report["assembly"]["verified_artifacts"] = hashes
    return spec, bom, files


def machine_screen(machines, stock, setup):
    results = []
    for machine in machines:
        table, travel = machine["table_mm"], machine["travel_mm"]
        orientations = []
        for oriented_stock in (stock, [stock[1], stock[0], stock[2]]):
            space = [
                round(size + allowance, 6)
                for size, allowance in zip(oriented_stock, setup)
            ]
            limits = (min(table[0], travel[0]), min(table[1], travel[1]), travel[2])
            fits = all(required <= limit for required, limit in zip(space, limits))
            orientations.append({"required_xyz_mm": space, "fits": fits})
        results.append({**machine, "orientations": orientations})
    if not results:
        return "unknown", results
    fits = any(
        orientation["fits"] for row in results for orientation in row["orientations"]
    )
    return ("pass" if fits else "fail"), results


def screen_part(row, spec, supplier, order_quantity):
    part = row["part_id"]
    if row["decision"] == "buy":
        return {
            **row,
            "status": "buy",
            "gap": "The simplified sensor envelope supplies no commercial part ID or offer.",
        }

    nominal = dimensions(spec, f"{part}_mm", 3)
    tolerance = QUOTE_SPEC["general_plus_minus_mm"]
    stock = [
        round(size + tolerance + allowance, 6)
        for size, allowance in zip(nominal, QUOTE_SPEC["blank_allowance_xyz_mm"])
    ]
    envelope, machines = machine_screen(
        supplier["machines"], stock, QUOTE_SPEC["setup_allowance_xyz_mm"]
    )
    minimum = supplier["published_minimum_order_quantity"]
    quantity_status = "unknown"
    if minimum is not None:
        if order_quantity < minimum:
            quantity_status = "fail"
        elif row["quantity"] >= minimum:
            quantity_status = "pass"
    range_mm = supplier["published_tolerance_range_mm"]
    requested = min(tolerance, QUOTE_SPEC["bore_diameter_and_xy_plus_minus_mm"])
    tolerance_status = "unknown"
    if range_mm and requested >= range_mm[1]:
        tolerance_status = "pass"
    elif range_mm and requested < range_mm[0]:
        tolerance_status = "fail"
    published_families = supplier["published_material_families"]
    checks = {
        "machine_envelope": {"status": envelope, "machines": machines},
        "quantity": {
            "status": quantity_status,
            "requested_order_quantity": order_quantity,
            "published_minimum_order_quantity": minimum,
        },
        "published_tolerance": {
            "status": tolerance_status,
            "tightest_requested_plus_minus_mm": requested,
            "published_plus_minus_range_mm": range_mm,
        },
        "material_family": {
            "status": "pass"
            if QUOTE_SPEC["material_family"] in published_families
            else "unknown",
            "requested": QUOTE_SPEC["material_family"],
        },
        "material_grade_and_stock": {"status": "unknown"},
        "process_and_tool_access": {"status": "unknown"},
        "finish_and_inspection": {"status": "unknown"},
    }
    if any(check["status"] == "fail" for check in checks.values()):
        status = "rejected"
    else:
        status = "shortlisted" if envelope == "pass" else "gap"
    return {
        **row,
        "status": status,
        "drawing": f"drawings/{part}.svg",
        "step": f"parts/{part}.step",
        "nominal_xyz_mm": nominal,
        "planning_blank_xyz_mm": stock,
        "checks": checks,
    }


def rfq_text(supplier, city, rows):
    quote = QUOTE_SPEC
    lines = [
        "# UNSENT RFQ draft",
        "",
        f"To {supplier['name']} ({supplier['contact']})",
        f"Delivery destination {city}, India",
        "",
        "Please quote a one-off synthetic civil imaging bench fixture.",
        f"Proposed process and material are {quote['process']} using {quote['material_grade']}.",
        (
            f"Apply ±{quote['general_plus_minus_mm']:.2f} mm to general dimensions "
            f"and ±{quote['bore_diameter_and_xy_plus_minus_mm']:.2f} mm to bore diameter and XY location."
        ),
        quote["finish"],
        quote["inspection"],
        "The attached drawings give nominal dimensions. Please identify deviations requiring approval.",
        "",
    ]
    for row in rows:
        xyz = " × ".join(f"{value:g}" for value in row["nominal_xyz_mm"])
        lines.append(
            f"- {row['part_id']}, quantity {row['quantity']}, {xyz} mm. "
            f"See {row['drawing']} and {row['step']}."
        )
    lines.extend(
        [
            "",
            (
                "Please confirm the machine, setup and clamp/tool clearance, stock grade and size, "
                "achievable tolerances and finish, inspection method, and a proposed internal corner "
                "radius for the frame opening. Flag any drawing details needed before machining."
            ),
            (
                "Quote minimum order quantity, unit and setup prices, currency, taxes, freight, "
                "and estimated lead time to the delivery destination."
            ),
            "",
        ]
    )
    return "\n".join(lines)


def write_json(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    temporary.replace(path)


def publish_packet(output, city, supplier, report, verified):
    spec, bom, files = verified
    order_quantity = sum(row["quantity"] for row in bom if row["decision"] == "make")
    parts = [screen_part(row, spec, supplier, order_quantity) for row in bom]
    made = [row for row in parts if row["decision"] == "make"]
    for row in made:
        for name, check in row["checks"].items():
            if check["status"] != "pass":
                report["gaps"].append(
                    {
                        "part_id": row["part_id"],
                        "check": name,
                        "status": check["status"],
                    }
                )
    report["gaps"].extend(
        {"part_id": row["part_id"], "reason": row["gap"]}
        for row in parts
        if row["status"] == "buy"
    )
    draft = all(row["status"] == "shortlisted" for row in made)
    supplier_status = "public shortlist" if draft else "gap"
    if any(row["status"] == "rejected" for row in made):
        supplier_status = "rejected"
    packet = {
        "fixture": FIXTURE,
        "destination": {"city": city, "country": "India"},
        "supplier": supplier,
        "supplier_status": supplier_status,
        "assembly_report_sha256": report["assembly"]["report_sha256"],
        "quote_assumptions": QUOTE_SPEC,
        "parts": parts,
        "gaps": report["gaps"],
        "attachment_sha256": {path: digest(files[path]) for path in ATTACHMENTS},
        "rfq": {"status": "UNSENT", "file": "UNSENT-rfq.md"} if draft else None,
        "limitations": [
            "Quote assumptions are provisional for the synthetic fixture. Assembly tolerances in the upstream report are numerical verification settings.",
            "The envelope screen compares estimated setup dimensions with published table and travel, at 0 and 90 degrees. Tool reach, workholding, corner geometry, tolerance stack and inspection require review.",
            "Supplier pages are self-reported leads. Vendor confirmation, firm pricing, availability and delivery are unknown.",
        ],
    }
    with TemporaryDirectory(dir=output) as stage:
        staging = Path(stage) / "supplier-packet"
        staging.mkdir()
        for path in ATTACHMENTS:
            target = staging / path
            target.parent.mkdir(exist_ok=True)
            target.write_bytes(files[path])
        write_json(staging / "packet.json", packet)
        if draft:
            (staging / "UNSENT-rfq.md").write_text(
                rfq_text(supplier, city, made), encoding="utf-8"
            )
        artifacts = {
            f"supplier-packet/{path.relative_to(staging).as_posix()}": digest(
                path.read_bytes()
            )
            for path in sorted(staging.rglob("*"))
            if path.is_file()
        }
        staging.rename(output / "supplier-packet")
    report.update(
        status="shortlisted" if draft else "gaps",
        packet="supplier-packet/packet.json",
        rfq="supplier-packet/UNSENT-rfq.md" if draft else None,
        artifacts=artifacts,
    )


def run(source, output, city):
    source, output = source.resolve(), output.resolve()
    if not source.is_dir():
        raise ValueError("assembly output must be an existing directory")
    if output.is_relative_to(source):
        raise ValueError("new output directory must be outside the assembly output")
    supplier = load_object(SUPPLIERS.read_bytes())[city]
    output.mkdir()
    report = {"fixture": FIXTURE, "city": city, "status": "gaps", "gaps": []}
    try:
        verified = verify_assembly(source, report)
        if verified:
            publish_packet(output, city, supplier, report, verified)
    except (OSError, ValueError) as error:
        report.update(status="error", error=str(error))
    write_json(output / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assembly_output", type=Path)
    parser.add_argument("output", type=Path, help="new directory for this attempt")
    parser.add_argument("--city", required=True, choices=("Bengaluru", "Delhi"))
    args = parser.parse_args()
    try:
        report = run(args.assembly_output, args.output, args.city)
    except (OSError, TypeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 2
    print(json.dumps(report, allow_nan=False))
    return {"shortlisted": 0, "gaps": 1, "error": 2}[report["status"]]


if __name__ == "__main__":
    sys.exit(main())
