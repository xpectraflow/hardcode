"""Read-only reference checks for candidate folders and shelf run evidence.

Exit 0 reports internally consistent evidence as JSON, including an honestly
reported failed gate. Exit 1 signals invalid or inconsistent evidence.
"""

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from decimal import Decimal, DecimalException, Inexact, localcontext
from itertools import product
from pathlib import Path


class EvidenceError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise EvidenceError(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def invalid_constant(value):
    raise EvidenceError(f"non-finite JSON number {value}")


def read_record(path):
    try:
        result = json.loads(
            path.read_text(encoding="utf-8"),
            parse_float=Decimal,
            parse_constant=invalid_constant,
            object_pairs_hook=unique_object,
        )
        require(isinstance(result, dict), "expected a JSON object")
        return result
    except ValueError as exc:
        raise EvidenceError(f"{path.name}: {exc}") from exc


def rows(value, name):
    require(isinstance(value, list) and value, f"{name} must be a nonempty array")
    return value


def fields(record, keys, name):
    require(
        isinstance(record, dict) and record.keys() == set(keys.split()),
        f"{name} must contain exactly these fields: {keys}",
    )


def number(value, name, *, allow_zero=False):
    require(type(value) in (int, Decimal), f"{name} must be a JSON number")
    result = Decimal(value)
    require(
        result.is_finite() and (result > 0 or (allow_zero and result == 0)),
        f"{name} must be finite and {'nonnegative' if allow_zero else 'positive'}",
    )
    return result


def identifier(value, name):
    require(
        isinstance(value, str) and value and value.strip() == value,
        f"{name} must be a nonempty string without surrounding whitespace",
    )
    return value


def unique_ids(values, name):
    ids = [identifier(value, name) for value in values]
    require(len(ids) == len(set(ids)), f"duplicate ID in {name}")
    return set(ids)


def matches_number(reported, expected, name):
    actual = number(reported, name)
    # Evidence producers may serialize a binary float. Thresholds use raw inputs.
    require(
        abs(actual - expected) <= abs(expected) * Decimal("1e-12"),
        f"{name} mismatch: reported {actual}, recomputed {expected}",
    )


def verify_case(folder):
    case = read_record(folder / "case.json")
    fields(
        case,
        "parts requiredIds phases capacityWh stepSha256 massKg energyWh passed",
        "case",
    )
    parts = rows(case["parts"], "parts")
    phases = rows(case["phases"], "phases")
    for part in parts:
        fields(part, "id mass_g", "part in grams")
    for phase in phases:
        fields(phase, "id seconds watts", "phase in seconds and watts")
    required = unique_ids(rows(case["requiredIds"], "requiredIds"), "requiredIds")
    actual = unique_ids([part["id"] for part in parts], "parts")
    require(
        actual == required,
        f"part coverage mismatch: missing {sorted(required - actual)}, extra {sorted(actual - required)}",
    )
    unique_ids([phase["id"] for phase in phases], "phases")

    step = (folder / "plate.step").read_bytes()
    require(step, "plate.step is empty")
    digest = hashlib.sha256(step).hexdigest()
    require(case["stepSha256"] == digest, "plate.step SHA-256 mismatch")

    with localcontext() as exact:
        exact.traps[Inexact] = True
        mass = sum(number(part["mass_g"], "mass_g") for part in parts) / 1000
        joules = sum(
            number(phase["seconds"], "seconds") * number(phase["watts"], "watts")
            for phase in phases
        )
        passed = joules <= number(case["capacityWh"], "capacityWh") * 3600
    energy = joules / 3600
    matches_number(case["massKg"], mass, "massKg")
    matches_number(case["energyWh"], energy, "energyWh")
    require(case["passed"] is passed, f"passed mismatch: recomputed {passed}")
    return {
        "massKg": str(mass),
        "energyWh": str(energy),
        "passed": passed,
        "stepSha256": digest,
    }


def step_box_extents(step):
    """Read the axis-aligned, planar single-box STEP subset used by the shelf."""
    source = step.decode("ascii")
    data = re.fullmatch(
        r"ISO-10303-21;\s*HEADER;.*?ENDSEC;\s*DATA;(.*?)ENDSEC;\s*END-ISO-10303-21;\s*",
        source,
        re.DOTALL,
    )
    require(data, "invalid STEP envelope")
    entities = {}
    for statement in data[1].strip().removesuffix(";").split(";"):
        entity = re.fullmatch(r"\s*#(\d+)\s*=\s*(.*?)\s*", statement, re.DOTALL)
        require(
            entity and entity[1] not in entities, "invalid or duplicate STEP entity"
        )
        entities[entity[1]] = re.sub(r"\s+", "", entity[2])

    def resolve(ref, pattern):
        match = re.fullmatch(pattern, entities.get(ref, ""))
        require(match, f"unsupported STEP box entity #{ref}")
        return match.groups()

    def triple(ref, kind):
        coords = resolve(ref, rf"{kind}\('',\(([^,()]+),([^,()]+),([^,()]+)\)\)")
        values = tuple(Decimal(coord) for coord in coords)
        require(all(value.is_finite() for value in values), f"non-finite STEP {kind}")
        return values

    def axis_of(direction):
        axes = [
            i for i, value in enumerate(triple(direction, "DIRECTION")) if value != 0
        ]
        require(len(axes) == 1, "STEP box direction must be axis-aligned")
        return axes[0]

    representations = [
        ref
        for ref, value in entities.items()
        if value.startswith("ADVANCED_BREP_SHAPE_REPRESENTATION(")
    ]
    require(len(representations) == 1, "expected one STEP BREP representation")
    solid, context = resolve(
        representations[0],
        r"ADVANCED_BREP_SHAPE_REPRESENTATION\('',\(#\d+,#(\d+)\),#(\d+)\)",
    )
    units = re.search(
        r"GLOBAL_UNIT_ASSIGNED_CONTEXT\(\((#[\d, #]+)\)\)", entities.get(context, "")
    )
    require(units, "missing STEP units")
    lengths = [
        entities.get(ref[1:], "")
        for ref in units[1].split(",")
        if "LENGTH_UNIT()" in entities.get(ref[1:], "")
    ]
    require(
        lengths == ["(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))"],
        "STEP length unit must be millimetres",
    )

    (shell,) = resolve(solid, r"MANIFOLD_SOLID_BREP\('',#(\d+)\)")
    (face_list,) = resolve(shell, r"CLOSED_SHELL\('',\((#[\d,#]+)\)\)")
    faces = []
    all_edges = Counter()
    directed = Counter()
    for face in face_list.split(","):
        bound, plane = resolve(
            face[1:], r"ADVANCED_FACE\('',\(#(\d+)\),#(\d+),\.[TF]\.\)"
        )
        (placement,) = resolve(plane, r"PLANE\('',#(\d+)\)")
        plane_point, normal, reference = resolve(
            placement, r"AXIS2_PLACEMENT_3D\('',#(\d+),#(\d+),#(\d+)\)"
        )
        plane_axis = axis_of(normal)
        plane_offset = triple(plane_point, "CARTESIAN_POINT")[plane_axis]
        require(
            axis_of(reference) != plane_axis, "invalid STEP plane reference direction"
        )
        loop, bound_orientation = resolve(
            bound, r"FACE_(?:OUTER_)?BOUND\('',#(\d+),\.([TF])\.\)"
        )
        (edge_list,) = resolve(loop, r"EDGE_LOOP\('',\((#[\d,#]+)\)\)")
        boundary = []
        for oriented in edge_list.split(","):
            edge, orientation = resolve(
                oriented[1:], r"ORIENTED_EDGE\('',\*,\*,#(\d+),\.([TF])\.\)"
            )
            start, end, curve = resolve(
                edge, r"EDGE_CURVE\('',#(\d+),#(\d+),#(\d+),\.[TF]\.\)"
            )
            line_point, vector = resolve(curve, r"LINE\('',#(\d+),#(\d+)\)")
            direction, scale = resolve(vector, r"VECTOR\('',#(\d+),([^,()]+)\)")
            line_axis = axis_of(direction)
            line_origin = triple(line_point, "CARTESIAN_POINT")
            number(Decimal(scale), "STEP vector magnitude")
            endpoints = []
            for vertex in (start, end):
                (point,) = resolve(vertex, r"VERTEX_POINT\('',#(\d+)\)")
                position = triple(point, "CARTESIAN_POINT")
                require(
                    position[plane_axis] == plane_offset
                    and all(
                        value == line_origin[i]
                        for i, value in enumerate(position)
                        if i != line_axis
                    ),
                    "STEP vertex is off its edge line or face plane",
                )
                endpoints.append(position)
            if orientation == "F":
                endpoints.reverse()
            first, second = endpoints
            require(first[line_axis] != second[line_axis], "zero-length STEP box edge")
            boundary.append((first, second))
            all_edges[frozenset(endpoints)] += 1
            directed[(edge, "T" if orientation == bound_orientation else "F")] += 1
        require(
            len(boundary) == 4
            and all(
                edge[1] == boundary[(i + 1) % 4][0] for i, edge in enumerate(boundary)
            ),
            "STEP face must have a closed four-edge boundary",
        )
        faces.append(frozenset(edge[0] for edge in boundary))

    require(
        len(directed) == 24
        and all(
            count == 1 and directed[(key, "T")] == directed[(key, "F")]
            for (key, _), count in directed.items()
        ),
        "STEP edge entities must be shared by opposite faces",
    )
    vertices = set().union(*faces)
    require(len(vertices) == 8, "expected eight STEP box vertices")
    axes = [sorted(set(values)) for values in zip(*vertices)]
    require(
        all(len(axis) == 2 for axis in axes) and vertices == set(product(*axes)),
        "STEP vertices do not form an axis-aligned box",
    )
    expected_faces = {
        frozenset(v for v in vertices if v[i] == value)
        for i, axis in enumerate(axes)
        for value in axis
    }
    require(
        len(faces) == 6
        and set(faces) == expected_faces
        and len(all_edges) == 12
        and set(all_edges.values()) == {2},
        "STEP faces do not form a closed box",
    )
    return tuple(high - low for low, high in axes)


def shelf_attempt(run, attempt, revision, dimensions, spec):
    name = f"rev-{revision}"
    folder = run / name
    plate = read_record(folder / "plate.json")
    fields(plate, "length width thickness", f"{name} plate")
    plate_dims = tuple(plate[key] for key in ("length", "width", "thickness"))
    require(
        all(type(value) is int for value in plate_dims) and plate_dims == dimensions,
        f"{name}: plate dimensions do not match spec revision order",
    )
    sku = "AL-{}x{}x{}".format(*dimensions)
    require(attempt["sku"] == sku, f"{name}: attempt SKU mismatch")

    step = (folder / "plate.step").read_bytes()
    digest = hashlib.sha256(step).hexdigest()
    require(attempt["step_sha256"] == digest, f"{name}: stale plate.step SHA-256")
    geometry = read_record(folder / "geometry.json")
    analysis = read_record(folder / "analysis.json")
    bom = read_record(folder / "bom.json")
    for label, record in (("geometry", geometry), ("analysis", analysis), ("BOM", bom)):
        require(
            record["step_sha256"] == digest,
            f"{name}: {label} references a stale plate.step",
        )
    extents = step_box_extents(step)
    require(
        extents == dimensions,
        f"{name}: STEP extents {extents} do not match plate {dimensions}",
    )
    length, width, thickness = extents
    volume = length * width * thickness
    inspection = read_record(folder / "inspection.json")
    for label, report in (("geometry", geometry), ("inspection", inspection)):
        measured = rows(report["extents_mm"], f"{name} {label} extents_mm")
        require(len(measured) == 3, f"{name}: expected three {label} extents")
        for axis, (actual, expected) in enumerate(zip(measured, extents)):
            matches_number(actual, expected, f"{name} {label} extents_mm[{axis}]")
        matches_number(report["volume_mm3"], volume, f"{name} {label} volume_mm3")

    # Closed-form cantilever under a tip force, with E in N/mm².
    load = spec["tip_load_n"]
    deflection_numerator = 4 * load * length**3
    deflection_denominator = 69000 * width * thickness**3
    stress_numerator = 6 * load * length
    stress_denominator = width * thickness**2
    deflection = deflection_numerator / deflection_denominator
    stress = stress_numerator / stress_denominator
    matches_number(
        analysis["deflection_mm"], deflection, f"{name} analysis deflection_mm"
    )
    matches_number(analysis["stress_mpa"], stress, f"{name} analysis stress_mpa")

    require(
        bom["sku"] == sku and type(bom["quantity"]) is int and bom["quantity"] == 1,
        f"{name}: expected one unit of BOM SKU {sku}",
    )
    stock = bom["stock"]
    if stock is not None:
        fields(stock, "available price_usd", f"{name} stock")
        available = number(
            stock["available"], f"{name} stock available", allow_zero=True
        )
        price = number(stock["price_usd"], f"{name} stock price_usd")
    checks = {
        "SHELF-DEFLECTION": deflection_numerator
        <= spec["max_deflection_mm"] * deflection_denominator,
        "SHELF-STRESS": stress_numerator <= spec["max_stress_mpa"] * stress_denominator,
        "SHELF-PRICE": stock is not None and price <= spec["max_price_usd"],
        "SHELF-STOCK": stock is not None and available >= bom["quantity"],
    }
    reported = attempt["checks"]
    require(
        isinstance(reported, dict) and reported.keys() == checks.keys(),
        f"{name}: check IDs mismatch",
    )
    for key, expected in checks.items():
        require(
            reported[key] is expected, f"{name}: {key} mismatch: recomputed {expected}"
        )
    return {
        "revision": revision,
        "sku": sku,
        "checks": checks,
        "step_sha256": digest,
        "deflection_mm": str(deflection),
        "stress_mpa": str(stress),
    }


def verify_shelf(run):
    spec = read_record(run / "spec.json")
    state = read_record(run / "state.json")
    require(state["solver"] == "beam", "expected shelf beam solver evidence")
    for key in ("tip_load_n", "max_deflection_mm", "max_stress_mpa", "max_price_usd"):
        spec[key] = number(spec[key], f"spec {key}")
    thicknesses = rows(spec["thicknesses_mm"], "spec thicknesses_mm")
    length, width = spec["length_mm"], spec["width_mm"]
    require(
        all(type(v) is int and v > 0 for v in (length, width, *thicknesses)),
        "spec plate dimensions must be positive integer millimetres",
    )
    thicknesses = list(dict.fromkeys(thicknesses))
    results = []
    passed = False
    for revision, attempt in enumerate(rows(state["attempts"], "state attempts"), 1):
        require(
            not passed and revision <= len(thicknesses),
            "unexpected extra shelf attempt",
        )
        fields(attempt, "revision sku checks step_sha256", "attempt")
        require(
            type(attempt["revision"]) is int and attempt["revision"] == revision,
            f"expected shelf revision {revision}",
        )
        result = shelf_attempt(
            run, attempt, revision, (length, width, thicknesses[revision - 1]), spec
        )
        results.append(result)
        passed = all(result["checks"].values())
    require(
        passed or len(results) == len(thicknesses),
        "shelf attempts ended before a pass or exhaustion",
    )
    require(
        {p.name for p in run.glob("rev-*") if p.is_dir()}
        == {f"rev-{row['revision']}" for row in results},
        "shelf revision folders do not match attempts",
    )
    status = "awaiting_review" if passed else "exhausted"
    require(state["status"] == status, f"shelf status mismatch: recomputed {status}")

    hashes = state["hashes"]
    require(isinstance(hashes, dict), "state hashes must be an object")
    normalized = unique_object(
        (key.replace("\\", "/"), value) for key, value in hashes.items()
    )
    evidence = {
        p.relative_to(run).as_posix(): p
        for p in run.rglob("*")
        if p.is_file() and p not in (run / "state.json", run / "events.jsonl")
    }
    require(
        normalized.keys() == evidence.keys(), "shelf manifest file coverage mismatch"
    )
    for name, path in evidence.items():
        require(
            hashlib.sha256(path.read_bytes()).hexdigest() == normalized[name],
            f"shelf manifest SHA-256 mismatch: {name}",
        )
    return {"status": status, "passed": passed, "attempts": results}


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=__doc__, usage="%(prog)s <folder> | %(prog)s shelf <run>"
    )
    parser.add_argument("folder_or_shelf")
    parser.add_argument("run", nargs="?", type=Path)
    args = parser.parse_args(argv)
    if args.folder_or_shelf == "shelf" and args.run is None:
        parser.error("shelf requires a run folder")
    if args.run is not None and args.folder_or_shelf != "shelf":
        parser.error("expected shelf <run>")
    try:
        with localcontext() as context:
            context.prec = 50
            result = (
                verify_case(Path(args.folder_or_shelf))
                if args.run is None
                else verify_shelf(args.run)
            )
    except (OSError, ValueError, KeyError, DecimalException) as exc:
        print(f"oracle: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
