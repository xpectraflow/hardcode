from decimal import Decimal

from pydantic import Field

from . import Nonnegative, Positive, Spec, require


class Cup(Spec):
    diameter_mm: Positive
    mass_g: Positive
    crush_limit_per_jaw_N: Positive


class Input(Spec):
    min_open_mm: Nonnegative
    max_open_mm: Positive
    insertion_gap_mm: Positive
    per_jaw_limit_N: Positive
    friction: Positive = Field(ge=1e-9)
    load_factor: float = Field(ge=1, le=100)
    cups: list[Cup] = Field(min_length=2, max_length=24)


def solve(s, o):
    require(s.max_open_mm > s.min_open_mm, "Invalid jaw stroke")
    rows = []
    for c in s.cups:
        lower = c.mass_g * 0.00980665 * s.load_factor / (2 * s.friction)
        upper = min(s.per_jaw_limit_N, c.crush_limit_per_jaw_N)
        travel = s.min_open_mm < c.diameter_mm and Decimal(
            str(c.diameter_mm)
        ) + Decimal(str(s.insertion_gap_mm)) <= Decimal(str(s.max_open_mm))
        rows.append(
            {
                "diameter_mm": c.diameter_mm,
                "travel_ok": travel,
                "min_per_jaw_N": lower,
                "max_per_jaw_N": upper,
                "possible": travel and lower <= upper,
            }
        )
    o.table("limits", rows)
    o.table(
        "sweep",
        [
            {"opening_mm": g, "left_mm": -g / 2, "right_mm": g / 2}
            for g in sorted(
                {
                    s.min_open_mm + (s.max_open_mm - s.min_open_mm) * j / 40
                    for j in range(41)
                }
            )
        ],
    )
    return o.result(
        "candidate" if all(c["possible"] for c in rows) else "rework",
        rows,
        "Two symmetric dry friction contacts and adjustable force by cup. Total insertion gap. Verify deformation, slip and force control with actual cups.",
    )
