"""FreeCADCmd worker for the synthetic civil imaging payload fixture."""

import sys
from itertools import combinations, product
from math import pi
from pathlib import Path

import FreeCAD as App
import Part

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hardcode.assembly import (
    LENGTH_TOLERANCE_MM,
    PARTS,
    VOLUME_TOLERANCE_MM3,
    read_json,
    write_json,
)


def parameters(doc, spec):
    obj = doc.addObject("App::FeaturePython", "Parameters")
    for key, properties in {
        "frame_mm": ("FrameX", "FrameY", "FrameZ"),
        "opening_mm": ("OpeningX", "OpeningY"),
        "mount_mm": ("MountX", "MountY", "MountZ"),
        "sensor_mm": ("SensorX", "SensorY", "SensorZ"),
        "bolt_pattern_mm": ("PitchX", "PitchY", "HoleDiameter"),
        "mount_offset_mm": ("MountOffsetX", "MountOffsetY", "MountOffsetZ"),
        "sensor_offset_mm": ("SensorOffsetX", "SensorOffsetY", "SensorOffsetZ"),
    }.items():
        for name, value in zip(properties, spec[key], strict=True):
            obj.addProperty("App::PropertyFloat", name, "Dimensions (mm)")
            setattr(obj, name, value)


def position(obj, coordinates):
    for axis, expression in zip("xyz", coordinates, strict=True):
        obj.setExpression(f"Placement.Base.{axis}", f"({expression}) * 1 mm")


def box(doc, name, size, center):
    x, y, z = center
    length, width, _ = size
    body = doc.addObject("Part::Box", name)
    for prop, expression in zip(("Length", "Width", "Height"), size, strict=True):
        body.setExpression(prop, f"({expression}) * 1 mm")
    position(body, (f"{x} - ({length}) / 2", f"{y} - ({width}) / 2", z))
    return body


def cut(doc, name, base, tool):
    result = doc.addObject("Part::Cut", name)
    result.Base, result.Tool = base, tool
    for obj in (base, tool):
        if obj.ViewObject:
            obj.ViewObject.Visibility = False
    return result


def hole_centers(pattern, center):
    pitch_x, pitch_y, _ = pattern
    return sorted(
        (center[0] + x, center[1] + y)
        for x, y in product((-pitch_x / 2, pitch_x / 2), (-pitch_y / 2, pitch_y / 2))
    )


def drill(doc, name, blank, center, thickness):
    x, y, z = center
    for index, (sign_x, sign_y) in enumerate(product((-1, 1), repeat=2), 1):
        tool = doc.addObject("Part::Cylinder", f"{name}Bore{index}")
        tool.setExpression("Radius", "Parameters.HoleDiameter / 2 * 1 mm")
        tool.setExpression("Height", f"({thickness} + 2) * 1 mm")
        position(
            tool,
            (
                f"{x} + {sign_x} * Parameters.PitchX / 2",
                f"{y} + {sign_y} * Parameters.PitchY / 2",
                f"{z} - 1",
            ),
        )
        feature = name if index == 4 else f"{name}Cut{index}"
        blank = cut(doc, feature, blank, tool)
    return blank


def build(doc, spec):
    parameters(doc, spec)
    frame_center = ("0", "0", "0")
    mount_center = (
        "Parameters.MountOffsetX",
        "Parameters.MountOffsetY",
        "Parameters.FrameZ + Parameters.MountOffsetZ",
    )
    sensor_center = tuple(
        f"{base} + Parameters.SensorOffset{axis}"
        for base, axis in zip(mount_center, "XYZ", strict=True)
    )
    sensor_center = (*sensor_center[:2], f"{sensor_center[2]} + Parameters.MountZ")
    sizes = {
        name: tuple(f"Parameters.{name.title()}{axis}" for axis in "XYZ")
        for name in PARTS
    }
    stock = box(doc, "FrameStock", sizes["frame"], frame_center)
    opening = box(
        doc,
        "FrameOpening",
        ("Parameters.OpeningX", "Parameters.OpeningY", "Parameters.FrameZ + 2"),
        ("0", "0", "-1"),
    )
    rim = cut(doc, "FrameRim", stock, opening)
    frame = drill(doc, "frame", rim, frame_center, sizes["frame"][2])
    plate = box(doc, "MountStock", sizes["mount"], mount_center)
    mount = drill(doc, "mount", plate, mount_center, sizes["mount"][2])
    sensor = box(doc, "sensor", sizes["sensor"], sensor_center)
    sensor.Label = "sensor (simplified purchased envelope)"
    doc.recompute()
    return {"frame": frame, "mount": mount, "sensor": sensor}


def checked(ok, **evidence):
    return {"status": "pass" if ok else "fail", **evidence}


def close(a, b, tolerance=LENGTH_TOLERANCE_MM):
    return abs(a - b) <= tolerance


def bounds(shape):
    box = shape.BoundBox
    return [box.XMin, box.YMin, box.ZMin, box.XMax, box.YMax, box.ZMax]


def measure(shape):
    box = shape.BoundBox
    bores = set()
    for face in shape.Faces:
        surface = face.Surface
        if (
            isinstance(surface, Part.Cylinder)
            and close(abs(surface.Axis.z), 1)
            and close(face.BoundBox.ZMin, box.ZMin)
            and close(face.BoundBox.ZMax, box.ZMax)
        ):
            bores.add(
                tuple(
                    round(value, 8)
                    for value in (
                        surface.Center.x,
                        surface.Center.y,
                        2 * surface.Radius,
                    )
                )
            )
    return {
        "valid": shape.isValid(),
        "solid_count": len(shape.Solids),
        "bounds_mm": bounds(shape),
        "volume_mm3": shape.Volume,
        "through_bores_xy_diameter_mm": sorted(bores),
    }


def same_bores(expected, actual):
    return len(expected) == len(actual) and all(
        all(close(x, y) for x, y in zip(a, b, strict=True))
        for a, b in zip(expected, actual, strict=True)
    )


def same_solid(expected, actual, expected_shape, actual_shape):
    if not (
        actual["valid"]
        and actual["solid_count"] == 1
        and all(
            close(a, b)
            for a, b in zip(expected["bounds_mm"], actual["bounds_mm"], strict=True)
        )
        and close(expected["volume_mm3"], actual["volume_mm3"], VOLUME_TOLERANCE_MM3)
        and same_bores(
            expected["through_bores_xy_diameter_mm"],
            actual["through_bores_xy_diameter_mm"],
        )
    ):
        return False
    shared = expected_shape.common(actual_shape).Volume
    return close(
        expected["volume_mm3"] + actual["volume_mm3"], 2 * shared, VOLUME_TOLERANCE_MM3
    )


def check_native(spec, roots, shapes, native):
    opening_x, opening_y = spec["opening_mm"]
    dx, dy, dz = spec["mount_offset_mm"]
    sx, sy, sz = spec["sensor_offset_mm"]
    frame_z = spec["frame_mm"][2]
    mount_z = spec["mount_mm"][2]
    centers = {
        "frame": (0, 0, 0),
        "mount": (dx, dy, dz + frame_z),
        "sensor": (dx + sx, dy + sy, dz + frame_z + mount_z + sz),
    }
    pattern = spec["bolt_pattern_mm"]
    bore_area = pi * (pattern[2] / 2) ** 2
    parts = {}
    for name, actual in native.items():
        x, y, z = spec[f"{name}_mm"]
        cx, cy, bottom = centers[name]
        expected_bounds = [
            cx - x / 2,
            cy - y / 2,
            bottom,
            cx + x / 2,
            cy + y / 2,
            bottom + z,
        ]
        expected_bores = []
        area = x * y
        if name != "sensor":
            expected_bores = [
                (*xy, pattern[2]) for xy in hole_centers(pattern, centers[name])
            ]
            area -= 4 * bore_area
        if name == "frame":
            area -= opening_x * opening_y
        volume = area * z
        ok = (
            actual["valid"]
            and actual["solid_count"] == 1
            and all(
                close(a, b)
                for a, b in zip(expected_bounds, actual["bounds_mm"], strict=True)
            )
            and close(volume, actual["volume_mm3"], VOLUME_TOLERANCE_MM3)
            and same_bores(expected_bores, actual["through_bores_xy_diameter_mm"])
        )
        parts[name] = checked(
            ok,
            expected_bounds_mm=expected_bounds,
            expected_volume_mm3=volume,
            expected_through_bores_xy_diameter_mm=expected_bores,
            actual=actual,
        )
    opening_probe = Part.makeBox(
        opening_x, opening_y, frame_z, App.Vector(-opening_x / 2, -opening_y / 2, 0)
    )
    opening_overlap = opening_probe.common(shapes["frame"]).Volume
    ok = (
        set(roots) == PARTS.keys()
        and opening_overlap <= VOLUME_TOLERANCE_MM3
        and all(p["status"] == "pass" for p in parts.values())
    )
    return checked(
        ok,
        part_count=len(roots),
        part_ids=sorted(roots),
        solid_count=sum(len(obj.Shape.Solids) for obj in roots.values()),
        opening_obstruction_mm3=opening_overlap,
        parts=parts,
    )


def check_step(native_shapes, native):
    assembly = Part.read("assembly.step")
    solids = assembly.Solids
    measured = [measure(solid) for solid in solids]
    parts = {}
    for name, expected_shape in native_shapes.items():
        expected = native[name]
        matches = [
            index
            for index, (solid, actual) in enumerate(zip(solids, measured, strict=True))
            if same_solid(expected, actual, expected_shape, solid)
        ]
        part_file = Part.read(f"parts/{name}.step")
        actual = measure(part_file)
        parts[name] = checked(
            len(matches) == 1
            and same_solid(expected, actual, expected_shape, part_file),
            assembly_solid_indices=matches,
            part_export=actual,
        )
    used = {
        index for part in parts.values() for index in part["assembly_solid_indices"]
    }
    ok = (
        assembly.isValid()
        and len(solids) == len(native) == len(used)
        and all(part["status"] == "pass" for part in parts.values())
    )
    return checked(ok, solid_count=len(solids), solids=measured, parts=parts)


def check_interfaces(shapes, native):
    overlaps = [
        {"part_ids": [a, b], "volume_mm3": shapes[a].common(shapes[b]).Volume}
        for a, b in combinations(shapes, 2)
    ]
    interference = checked(
        all(pair["volume_mm3"] <= VOLUME_TOLERANCE_MM3 for pair in overlaps),
        pairs=overlaps,
    )
    frame, mount, sensor = (native[name] for name in PARTS)
    frame_bores = frame["through_bores_xy_diameter_mm"]
    mount_bores = mount["through_bores_xy_diameter_mm"]
    mount_gap = mount["bounds_mm"][2] - frame["bounds_mm"][5]
    aligned = len(frame_bores) == 4 and same_bores(frame_bores, mount_bores)
    mount_check = checked(
        aligned and close(mount_gap, 0),
        aligned_bores=aligned,
        seating_gap_mm=mount_gap,
        frame_bores_mm=frame_bores,
        mount_bores_mm=mount_bores,
    )
    sx0, sy0, sz0, sx1, sy1, _ = sensor["bounds_mm"]
    mx0, my0, _, mx1, my1, mz1 = mount["bounds_mm"]
    overhang = max(mx0 - sx0, my0 - sy0, sx1 - mx1, sy1 - my1, 0)
    # This fixture calls for full support, including at every projected bore.
    supported = all(
        (x - min(max(x, sx0), sx1)) ** 2 + (y - min(max(y, sy0), sy1)) ** 2
        >= (d / 2) ** 2
        for x, y, d in mount_bores
    )
    sensor_check = checked(
        close(sz0, mz1) and close(overhang, 0) and supported,
        seating_gap_mm=sz0 - mz1,
        max_overhang_mm=overhang,
    )
    return {
        "interference": interference,
        "mount_alignment": mount_check,
        "sensor_seating": sensor_check,
    }


def drawing(name, part, opening=None):
    x0, y0, z0, x1, y1, z1 = part["bounds_mm"]
    width, height, thickness = x1 - x0, y1 - y0, z1 - z0
    bores = part["through_bores_xy_diameter_mm"]
    scale = min(400 / width, 160 / height)
    w, h = width * scale, height * scale
    elements = [
        f'<rect x="45" y="60" width="{w}" height="{h}"/>',
        f'<path d="M45 55V35 M{45 + w} 55V35 M45 40H{45 + w} M40 60H20 M40 {60 + h}H20 M25 60V{60 + h}"/>',
    ]
    labels = [
        (45 + w / 2, 35, f"{width:g} mm"),
        (30, 56, f"{height:g} mm"),
        (45, 250, f"Thickness {thickness:g} mm"),
        (45, 275, "Hole locations in mm from lower-left of top view (X, Y, diameter)"),
    ]
    if opening:
        ox, oy = opening
        elements.append(
            f'<rect x="{45 + (w - ox * scale) / 2}" y="{60 + (h - oy * scale) / 2}" '
            f'width="{ox * scale}" height="{oy * scale}"/>'
        )
        labels.append((260, 250, f"Centered opening {ox:g} × {oy:g} mm"))
    for index, (x, y, diameter) in enumerate(bores, 1):
        cx, cy = 45 + (x - x0) * scale, 60 + (y1 - y) * scale
        elements.append(f'<circle cx="{cx}" cy="{cy}" r="{diameter * scale / 2}"/>')
        labels.extend(
            [
                (cx + 8, cy - 6, str(index)),
                (
                    45,
                    275 + 19 * index,
                    f"{index}. ({x - x0:g}, {y - y0:g}, Ø{diameter:g})",
                ),
            ]
        )
    texts = "".join(f'<text x="{x}" y="{y}">{value}</text>' for x, y, value in labels)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="395" viewBox="0 0 640 395">\n'
        f'<rect width="640" height="395" fill="white"/><title>{name} dimensions</title>\n'
        f'<g stroke="#202124" fill="none">{"".join(elements)}</g>\n'
        f'<g font-family="sans-serif" font-size="13"><text x="45" y="18">{name} · top view</text>'
        f"{texts}</g></svg>\n"
    )


def main():
    spec = read_json(Path("spec.json"))
    doc = App.newDocument("CivilImagingPayload")
    parts = build(doc, spec)
    native_file = Path("assembly.FCStd").resolve()
    doc.saveAs(str(native_file))
    Part.export(list(parts.values()), str(Path("assembly.step").resolve()))
    Path("parts").mkdir()
    for name, obj in parts.items():
        Part.export([obj], str(Path(f"parts/{name}.step").resolve()))
    App.closeDocument(doc.Name)

    doc = App.openDocument(str(native_file))
    doc.recompute()
    roots = {
        obj.Name: obj for obj in doc.RootObjects if obj.isDerivedFrom("Part::Feature")
    }
    shapes = {name: doc.getObject(name).Shape for name in PARTS}
    native = {name: measure(shape) for name, shape in shapes.items()}
    checks = {
        "native": check_native(spec, roots, shapes, native),
        "step": check_step(shapes, native),
        **check_interfaces(shapes, native),
    }
    Part.makeCompound(list(shapes.values())).exportStl(
        str(Path("preview.stl").resolve())
    )
    Path("drawings").mkdir()
    for name, decision in PARTS.items():
        if decision == "make":
            opening = spec["opening_mm"] if name == "frame" else None
            Path(f"drawings/{name}.svg").write_text(
                drawing(name, native[name], opening), encoding="utf-8"
            )
    App.closeDocument(doc.Name)
    write_json(
        Path("worker-report.json"),
        {
            "freecad_version": list(App.Version()),
            "tolerances": {
                "length_mm": LENGTH_TOLERANCE_MM,
                "volume_mm3": VOLUME_TOLERANCE_MM3,
            },
            "checks": checks,
        },
    )


main()
