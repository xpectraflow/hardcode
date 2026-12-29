from math import hypot

from . import Positive, Spec, require
from .draw import drawing


class Input(Spec):
    minimum_feature_mm: Positive = 0.8
    diameter_mm: Positive
    height_mm: Positive
    wall_mm: Positive
    board_top_mm: Positive
    battery_width_mm: Positive
    battery_depth_mm: Positive
    battery_height_mm: Positive
    port_center_z_mm: Positive
    plug_width_mm: Positive
    plug_height_mm: Positive
    plug_inset_mm: Positive


def solve(s, o):
    from .cad import box, cut, cylinder, export

    d, h, t = s.diameter_mm, s.height_mm, s.wall_mm
    r = d / 2
    w, b, z = s.battery_width_mm, s.battery_height_mm, s.board_top_mm
    inset = s.plug_inset_mm
    x = r - inset
    low = s.port_center_z_mm - s.plug_height_mm / 2
    high = low + s.plug_height_mm
    require(
        z > t and z + b < h and hypot(w, s.battery_depth_mm) < d - 2 * t,
        "Invalid stack or battery envelope",
    )
    require(
        min(t, low - t, h - high) >= s.minimum_feature_mm
        and 0 <= x
        and hypot(x, s.plug_width_mm / 2) < r - t,
        "Invalid port location",
    )
    issues = []
    if x <= w / 2 and low <= z + b and high >= z:
        issues.append("battery")
    if low <= z:
        issues.append("board")
    drawing(
        o,
        "section",
        "Axial section from base",
        d,
        h,
        [
            ("Board stack", t, 0, d - 2 * t, z),
            ("Battery", r - w / 2, z, w, b),
            ("Plug", r + x, low, inset, high - low),
        ],
        ["Base at top of drawing. Plug enters from right."],
    )
    values = {"interference": issues, "port_bottom_mm": low}
    if not issues:
        shell = cut(cylinder(0, 0, 0, r, h), cylinder(0, 0, t, r - t, h))
        shell = cut(
            shell,
            box(
                x,
                -s.plug_width_mm / 2,
                low,
                inset + 1,
                s.plug_width_mm,
                s.plug_height_mm,
            ),
        )
        values["volume_mm3"] = export(o, "shell", shell)
    return o.result(
        "rework" if issues else "candidate",
        values,
        "Open cylinder with a centered battery and radial plug envelope including clearance. Confirm board shape, support, cable bend, tolerances and print settings.",
    )
