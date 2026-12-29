from itertools import pairwise
from math import cos, radians

from pydantic import Field

from . import Nonnegative, Positive, Spec, require
from .draw import plot


class Input(Spec):
    travel_each_way_deg: float = Field(gt=0, le=90)
    rated_output_Nm: Positive
    required_output_Nm: Positive
    drive_Wh_per_deg: Positive
    idle_W: Nonnegative
    bin_hours: Positive
    sun_angles_deg: list[float] = Field(min_length=2, max_length=288)
    normal_beam_W: list[Nonnegative]
    diffuse_W: list[Nonnegative]


def solve(s, o):
    n = len(s.sun_angles_deg)
    require(
        len(s.normal_beam_W) == len(s.diffuse_W) == n
        and n * s.bin_hours <= 24
        and all(abs(a) <= 90 for a in s.sun_angles_deg),
        "Invalid day bins",
    )
    positions = []
    rows = []
    for i, (a, p, d) in enumerate(
        zip(s.sun_angles_deg, s.normal_beam_W, s.diffuse_W, strict=True)
    ):
        x = max(-s.travel_each_way_deg, min(a, s.travel_each_way_deg))
        positions.append((i * s.bin_hours, x))
        rows.append(
            {
                "hour": i * s.bin_hours,
                "panel_deg": x,
                "fixed_Wh": (p * cos(radians(a)) + d) * s.bin_hours,
                "tracking_Wh": (p * cos(radians(a - x)) + d) * s.bin_hours,
            }
        )
    fixed = sum(r["fixed_Wh"] for r in rows)
    gross = sum(r["tracking_Wh"] for r in rows)
    travel = sum(abs(a[1] - b[1]) for a, b in pairwise([(0, 0), *positions, (24, 0)]))
    losses = 24 * s.idle_W + travel * s.drive_Wh_per_deg
    ok = s.rated_output_Nm >= s.required_output_Nm
    o.table("day", rows)
    plot(
        o,
        "motion",
        "Hour from start",
        "Panel normal from center (deg)",
        [("Command", positions)],
    )
    return o.result(
        "insufficient torque"
        if not ok
        else ("tracking" if gross - losses > fixed else "fixed"),
        {
            "fixed_Wh": fixed,
            "tracking_net_Wh": gross - losses,
            "travel_deg": travel,
            "losses_Wh": losses,
            "torque_ok": ok,
        },
        "Single axis, equal daylight bins. Electrical powers at normal incidence plus angle-independent diffuse power. Command assumed constant per bin. Return to center and 24 h standby included. Verify measured torque, shading and weather.",
    )
