from pydantic import Field

from . import Name, Positive, Spec, distinct, require
from .draw import drawing


class Tool(Spec):
    id: Name
    length_mm: Positive
    width_mm: Positive
    height_mm: Positive


class Input(Spec):
    drawer_width_mm: Positive
    drawer_depth_mm: Positive
    bed_width_mm: Positive
    bed_depth_mm: Positive
    wall_mm: Positive
    finger_clearance_mm: Positive
    tools: list[Tool] = Field(min_length=1, max_length=16)


def solve(s, o):
    from .cad import box, cut, export

    distinct([a.id for a in s.tools])
    x = y = row = 0
    t = s.wall_mm
    require(
        t >= 0.1 and min(v.height_mm for v in s.tools) >= 0.1,
        "Invalid feature below 0.1 mm",
    )
    margin = 2 * (t + s.finger_clearance_mm)
    layout = []
    for i, tool in enumerate(s.tools):
        w, d = tool.length_mm + margin, tool.width_mm + margin
        if x + w > s.drawer_width_mm:
            x, y, row = 0, y + row, 0
        layout.append(
            {
                "part": i + 1,
                "tool": tool.id,
                "x": x,
                "y": y,
                "width": w,
                "depth": d,
                "height": tool.height_mm + t,
                "bed": w <= s.bed_width_mm and d <= s.bed_depth_mm,
                "drawer": x + w <= s.drawer_width_mm and y + d <= s.drawer_depth_mm,
            }
        )
        x += w
        row = max(row, d)
    ok = all(p["bed"] and p["drawer"] for p in layout)
    o.table("layout", layout)
    if ok:
        drawing(
            o,
            "layout",
            "Drawer plan",
            s.drawer_width_mm,
            s.drawer_depth_mm,
            [(p["tool"], p["x"], p["y"], p["width"], p["depth"]) for p in layout],
        )
        for p in layout:
            w, d, h = p["width"], p["depth"], p["height"]
            actual = export(
                o,
                "tray-" + str(p["part"]),
                cut(box(0, 0, 0, w, d, h), box(t, t, t, w - 2 * t, d - 2 * t, h)),
            )
            cavity = (w - 2 * t) * (d - 2 * t) * (h - t)
            require(abs(w * d * h - actual - cavity) < cavity * 1e-6, "Invalid cavity")
    return o.result(
        "candidate" if ok else "repack",
        layout,
        "One open bin per tool, print separately. Input order shelf packing without rotation. Verify drawer height, printer Z and allowances. Repack is not proof of infeasibility.",
    )
