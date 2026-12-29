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


def schedule(s):
    # Optimize the daily path, including return, on a one-degree command grid.
    bound = s.travel_each_way_deg
    grid = sorted({-bound, bound, *range(-int(bound), int(bound) + 1)})
    cost = s.drive_Wh_per_deg
    scores = {0: 0}
    history = []
    for a, p in zip(s.sun_angles_deg, s.normal_beam_W, strict=True):
        links = {}
        next_scores = {}
        for x in grid:
            best, prev = max(
                (value - cost * abs(x - last), last) for last, value in scores.items()
            )
            links[x] = prev
            next_scores[x] = best + p * max(0, cos(radians(a - x))) * s.bin_hours
        scores = next_scores
        history.append(links)
    _, x = max((v - cost * abs(k), k) for k, v in scores.items())
    path = []
    for links in reversed(history):
        path.append(x)
        x = links[x]
    return path[::-1]


def solve(s, o):
    n = len(s.sun_angles_deg)
    require(
        len(s.normal_beam_W) == len(s.diffuse_W) == n
        and n * s.bin_hours <= 24
        and all(abs(a) <= 90 for a in s.sun_angles_deg),
        "Invalid day bins",
    )
    commands = schedule(s)
    positions = [(0, 0)]
    rows = []
    for i, (a, p, d) in enumerate(
        zip(s.sun_angles_deg, s.normal_beam_W, s.diffuse_W, strict=True)
    ):
        x = commands[i]
        positions.extend([(i * s.bin_hours, x), ((i + 1) * s.bin_hours, x)])
        rows.append(
            {
                "hour": i * s.bin_hours,
                "panel_deg": x,
                "fixed_Wh": (p * cos(radians(a)) + d) * s.bin_hours,
                "tracking_Wh": (p * max(0, cos(radians(a - x))) + d) * s.bin_hours,
            }
        )
    fixed = sum(r["fixed_Wh"] for r in rows)
    gross = sum(r["tracking_Wh"] for r in rows)
    positions.append((n * s.bin_hours, 0))
    travel = sum(abs(a[1] - b[1]) for a, b in pairwise(positions))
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
        "Single axis, equal daylight bins. Electrical powers at normal incidence plus angle-independent diffuse power. Net energy optimized on whole degrees plus end stops, constant per bin with perfect forecasts. Return to center and 24 h standby included. Verify measured torque, shading and weather.",
    )
