import itertools

from pydantic import Field

from . import Nonnegative, Positive, Spec, dec
from .draw import drawing


class Input(Spec):
    plate_width_mm: Positive
    plate_depth_mm: Positive
    datum_offset_mm: Nonnegative
    hole_diameter_mm: Positive
    hole_offsets_mm: list[Positive] = Field(min_length=1, max_length=32)
    row_mm: Positive
    locator_error_mm: Nonnegative
    bushing_error_mm: Nonnegative
    diametral_play_mm: Nonnegative
    allowed_radial_error_mm: Positive


def solve(s, o):
    err = (
        dec(s.locator_error_mm) + dec(s.bushing_error_mm) + dec(s.diametral_play_mm) / 2
    )
    xs = sorted(s.datum_offset_mm + x for x in s.hole_offsets_mm)
    r = s.hole_diameter_mm / 2 + float(err)
    y = s.row_mm
    edge = (
        min(
            xs[0] - s.datum_offset_mm,
            s.plate_width_mm - xs[-1],
            y,
            s.plate_depth_mm - y,
        )
        - r
    )
    ok = edge > 1e-6 and all(b - a > 2 * r + 1e-6 for a, b in itertools.pairwise(xs))
    o.table(
        "centers",
        [{"x_mm": x, "y_mm": y, "diameter_mm": s.hole_diameter_mm} for x in xs],
    )
    if ok:
        drawing(
            o,
            "jig",
            "Drill jig, top view",
            s.plate_width_mm,
            s.plate_depth_mm,
            [],
            [
                f"Datum at x={s.datum_offset_mm} mm. Hole diameter {s.hole_diameter_mm} mm. Centers in centers.csv."
            ],
            [(x, y, s.hole_diameter_mm / 2) for x in xs],
        )
    return o.result(
        "candidate" if ok and err <= dec(s.allowed_radial_error_mm) else "rework",
        {
            "worst_radial_mm": float(err),
            "centers_x_mm": xs,
            "minimum_edge_mm": edge,
            "clear": ok,
        },
        "Worst-case collinear radial errors plus half diametral play. Require more than 0.000001 mm clearance. Single row with orthogonal datum. Excludes tilt, tool runout and wear.",
    )
