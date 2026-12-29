from pydantic import Field

from . import Name, Nonnegative, Positive, Spec, distinct, require
from .draw import drawing


class Driver(Spec):
    id: Name
    min_mm: Positive
    max_mm: Positive


class Input(Spec):
    seat_datum: Name
    first_stop_mm: Positive
    pitch_mm: Positive
    stops: int = Field(ge=2, le=80)
    scatter_mm: Nonnegative
    drivers: list[Driver] = Field(min_length=1, max_length=50)


def solve(s, o):
    distinct([d.id for d in s.drivers])
    stops = [s.first_stop_mm + i * s.pitch_mm for i in range(s.stops)]
    results = []
    for d in s.drivers:
        require(d.max_mm > d.min_mm, "Invalid reach range")
        usable = [
            x for x in stops if d.min_mm + s.scatter_mm <= x <= d.max_mm - s.scatter_mm
        ]
        results.append(
            {"driver": d.id, "reachable_mm": usable, "covered": bool(usable)}
        )
    o.table(
        "stops",
        [
            {
                "index": i + 1,
                "distance_mm": x,
                "min_mm": x - s.scatter_mm,
                "max_mm": x + s.scatter_mm,
            }
            for i, x in enumerate(stops)
        ],
    )
    drawing(
        o,
        "buck",
        "Plan from " + s.seat_datum,
        stops[-1] + s.pitch_mm,
        250,
        [("Seat reference", 0, 0, s.first_stop_mm / 3, 250)],
        ["Stop positions in stops.csv. Reach is measured from x=0."],
        [(x, 125, s.pitch_mm / 6) for x in stops],
    )
    return o.result(
        "candidate" if all(d["covered"] for d in results) else "extend range",
        results,
        "Mock-up only. Reach intervals must already account for pedal motion. Each usable stop must fit including symmetric positioning scatter. Test seated posture, footwear, knee clearance and other controls in person.",
    )
