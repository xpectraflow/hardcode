from . import Positive, Spec, dec, require
from .draw import drawing


class Input(Spec):
    bay_width_mm: Positive
    bay_height_mm: Positive
    plate_mm: Positive
    board_width_mm: Positive
    board_height_mm: Positive
    screen_width_mm: Positive
    screen_height_mm: Positive
    plug_reach_mm: Positive
    min_gap_mm: Positive


def solve(s, o):
    w, h = s.bay_width_mm, s.bay_height_mm
    b, c = s.board_width_mm, s.board_height_mm
    x, y = s.screen_width_mm, s.screen_height_mm
    require(x < b and y < c, "Invalid display aperture")
    right = (dec(w) - dec(b)) / 2 - dec(s.plug_reach_mm)
    vertical = (dec(h) - dec(c)) / 2
    ok = min(right, vertical) >= dec(s.min_gap_mm)
    right, vertical = float(right), float(vertical)
    values = {"right_gap_mm": right, "vertical_gap_mm": vertical, "fit": ok}
    drawing(
        o,
        "clearance",
        "Rear keep-outs, centered board",
        w,
        h,
        [
            ("Board", (w - b) / 2, (h - c) / 2, b, c),
            ("Display cutout", (w - x) / 2, (h - y) / 2, x, y),
            ("Plug keep-out", (w + b) / 2, (h - c) / 2, s.plug_reach_mm, c),
        ],
        [f"Right clearance {right:g} mm. Negative values indicate interference."],
    )
    if ok:
        from .cad import box, cut, export

        t = s.plate_mm
        values["volume_mm3"] = export(
            o,
            "bezel",
            cut(box(0, 0, 0, w, h, t), box((w - x) / 2, (h - y) / 2, -1, x, y, t + 2)),
        )
    return o.result(
        "candidate" if ok else "rework",
        values,
        "Faceplate blank. Assumes centered screen and full-height right-side plug envelope. Check depth, corner radii, attachment holes and cable bend separately.",
    )
