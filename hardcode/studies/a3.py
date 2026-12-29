from math import sqrt

from pydantic import Field

from . import Name, Nonnegative, Positive, Spec, distinct, require


class Cell(Spec):
    id: Name
    capacity_N: Positive
    noise_N: Nonnegative
    step_N: Positive


class Input(Spec):
    range_N: Positive
    min_change_N: Positive
    reference_uncertainty_N: Nonnegative
    sensors: list[Cell] = Field(min_length=2, max_length=50)


def solve(s, o):
    distinct([c.id for c in s.sensors])
    require(s.min_change_N <= s.range_N, "Invalid force range")
    values = []
    rows = []
    for c in s.sensors:
        floor = 3 * sqrt(2) * c.noise_N + c.step_N + s.reference_uncertainty_N
        valid = c.capacity_N >= s.range_N and floor <= s.min_change_N
        values.append(
            {
                "id": c.id,
                "capacity_ok": c.capacity_N >= s.range_N,
                "floor_N": floor,
                "eligible": valid,
            }
        )
        if valid:
            for i in (0, 1, 2, 3, 4, 3, 2, 1, 0):
                rows.append(
                    {
                        "sensor": c.id,
                        "target_N": i * s.range_N / 4,
                        "reference_N": "",
                        "indication_N": "",
                        "residual_N": "",
                        "repeat": "",
                    }
                )
    o.table("shortlist", values)
    if rows:
        o.table("calibration", rows)
    return o.result(
        "shortlist" if rows else "no match",
        values,
        "Positive force only. Difference of two independent single readings. Three standard deviations of difference noise plus one step and the reference uncertainty on the change. Enter traceable loads and readings for loading and unloading. Verify drift, hysteresis and cross-axis response experimentally.",
    )
