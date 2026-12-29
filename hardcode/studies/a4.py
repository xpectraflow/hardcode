from fractions import Fraction
from math import ceil

from pydantic import Field

from . import Positive, Spec, require


class Input(Spec):
    length_m: Positive
    width_m: Positive
    camera_mass_g: Positive
    footprint_along_m: Positive
    footprint_across_m: Positive
    forward_overlap: float = Field(ge=0, lt=1)
    side_overlap: float = Field(ge=0, lt=1)
    stationary: bool


def solve(s, o):
    def count(length, size, overlap):
        length, size, overlap = (Fraction(str(x)) for x in (length, size, overlap))
        return 1 + max(0, ceil((length - size) / (size * (1 - overlap))))

    lanes = count(s.width_m, s.footprint_across_m, s.side_overlap)
    shots = count(s.length_m, s.footprint_along_m, s.forward_overlap)
    require(
        lanes * shots <= 2**53 - 1, "Invalid frame count beyond supported precision"
    )
    options = [
        {
            "concept": k,
            "motion_compatible": not s.stationary or k != "fixed wing only",
            "gap": gap,
        }
        for k, gap in [
            ("fixed wing only", "Turn area and launch constraints"),
            ("multirotor", "Hover stability and energy"),
            ("hybrid", "Transition and hover evidence"),
        ]
    ]
    o.table("concepts", options)
    return o.result(
        "coverage only",
        {
            "strips": lanes,
            "frames_per_strip": shots,
            "frames": lanes * shots,
            "options": options,
            "missing": [
                "Payload capacity including mount for "
                + str(s.camera_mass_g)
                + " g camera",
                "Measured footprint, resolution and blur",
                "Wind, terrain, endurance, reserve and approvals",
            ],
        },
        "Flat rectangular footprint and uniform overlap, no turns or transit. Motion compatibility alone cannot demonstrate feasibility.",
    )
