from math import hypot
from struct import iter_unpack

from . import Positive, Spec, require


class Input(Spec):
    board_width_mm: Positive
    board_depth_mm: Positive
    board_hole_pitch_mm: Positive
    chassis_pitch_mm: Positive
    travel_mm: Positive
    fastener_clearance_diameter_mm: Positive
    thickness_mm: Positive
    fastener_mm: Positive
    diametral_allowance_mm: Positive
    edge_mm: Positive
    chassis_width_limit_mm: Positive


def opening(mesh, centers):
    # Nearest projected triangle edge to each through-hole axis.
    radius = float("inf")
    for row in iter_unpack("<12x9f2x", mesh[84:]):
        for x, y in centers:
            for i in (0, 3, 6):
                a, b = row[i] - x, row[i + 1] - y
                u, v = row[i - 3] - x - a, row[i - 2] - y - b
                f = max(0, min(1, -(a * u + b * v) / (u * u + v * v))) if u or v else 0
                radius = min(radius, hypot(a + u * f, b + v * f))
    return 2 * radius


def solve(s, o):
    from .cad import box, cut, cylinder, export

    e, t = s.edge_mm, s.thickness_mm
    r = s.fastener_clearance_diameter_mm / 2
    require(
        min(e, t, r, s.travel_mm) >= 0.1
        and s.chassis_pitch_mm >= 2 * r + e
        and s.board_hole_pitch_mm >= 2 * r + e
        and s.board_width_mm >= s.board_hole_pitch_mm + 2 * r + e * 2
        and s.board_depth_mm >= 2 * (r + e),
        "Invalid edge or hole clearance",
    )
    w = max(s.board_width_mm, s.chassis_pitch_mm + 2 * (e + r))
    start = e + r
    stop = start + s.travel_mm
    board_y = stop + r + e + s.board_depth_mm / 2
    length = board_y + s.board_depth_mm / 2
    values = {
        "width_mm": w,
        "length_mm": length,
        "min_lead_mm": board_y - stop,
        "max_lead_mm": board_y - start,
    }
    if w > s.chassis_width_limit_mm:
        return o.result("rework", values, "Exceeds chassis width limit.")
    part = box(0, 0, 0, w, length, t)
    centers = []
    for side in [-1, 1]:
        x = (w + side * s.chassis_pitch_mm) / 2
        centers.extend(
            [(x, start), (x, stop), ((w + side * s.board_hole_pitch_mm) / 2, board_y)]
        )
        part = cut(part, box(x - r, start, -1, 2 * r, s.travel_mm, t + 2))
        for y in (start, stop):
            part = cut(part, cylinder(x, y, -1, r, t + 2))
        part = cut(
            part,
            cylinder((w + side * s.board_hole_pitch_mm) / 2, board_y, -1, r, t + 2),
        )
    values["volume_mm3"] = export(o, "carrier", part)
    values["mesh_opening_mm"] = opening(
        (o.folder / "carrier.stl").read_bytes(), centers
    )
    require(
        values["mesh_opening_mm"] >= s.fastener_mm + s.diametral_allowance_mm,
        "Invalid mesh clearance for shank plus allowance",
    )
    o.table(
        "trials",
        [
            {
                "lead_from_chassis_holes_mm": board_y - stop + i * s.travel_mm / 4,
                "repeat": j,
                "speed_m_s": "",
                "missed_bends": "",
                "rms_error_mm": "",
            }
            for i in range(5)
            for j in range(1, 4)
        ],
    )
    return o.result(
        "candidate",
        values,
        "Board center row ahead of two chassis slots. Face sensor away from plate. Verify washers, cable clearance and ground height. Repeat same course, speed and controller settings at each lead.",
    )
