from decimal import Decimal

from pydantic import Field

from . import Name, Nonnegative, Positive, Spec, distinct
from .draw import drawing


class Part(Spec):
    id: Name
    width_mm: Positive
    depth_mm: Positive
    datums: list[Name]


class Input(Spec):
    nest_width_mm: Positive
    nest_depth_mm: Positive
    stop_travel_mm: Nonnegative
    locator_scatter_mm: Nonnegative
    max_repeat_mm: Positive
    variants: list[Part] = Field(min_length=2, max_length=2)


def solve(s, o):
    a, b = s.variants
    distinct([a.id, b.id])
    travel = max(
        abs(Decimal(str(x)) - Decimal(str(y)))
        for x, y in ((a.width_mm, b.width_mm), (a.depth_mm, b.depth_mm))
    )
    shared = set(a.datums) & set(b.datums)
    missing = sorted({"base", "left", "front"} - shared)
    fits = [
        {
            "id": v.id,
            "stop_x_mm": v.width_mm,
            "stop_y_mm": v.depth_mm,
            "fits": v.width_mm <= s.nest_width_mm and v.depth_mm <= s.nest_depth_mm,
        }
        for v in s.variants
    ]
    o.table("stops", fits)
    ok = (
        all(p["fits"] for p in fits)
        and not missing
        and travel <= Decimal(str(s.stop_travel_mm))
        and s.locator_scatter_mm <= s.max_repeat_mm
    )
    if ok:
        drawing(
            o,
            "nest",
            "Shared nest",
            s.nest_width_mm,
            s.nest_depth_mm,
            [(v.id, 0, 0, v.width_mm, v.depth_mm) for v in s.variants],
            [
                "Base support. Left and front references at origin. Independent X and Y stops in stops.csv."
            ],
        )
    return o.result(
        "candidate" if ok else "rework",
        {
            "fits": fits,
            "missing": missing,
            "required_travel_mm": float(travel),
            "repeat_ok": s.locator_scatter_mm <= s.max_repeat_mm,
            "shared": ok,
        },
        "Axis-aligned envelope check. Named planes must be physically equivalent. Input scatter requires repeated seating trials. Probe access and clamps unverified.",
    )
