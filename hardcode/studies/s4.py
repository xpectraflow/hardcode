from math import cos, pi, radians, sin, sqrt, tan

from pydantic import Field

from . import Nonnegative, Positive, Spec, require


class Input(Spec):
    outer_diameter_mm: Positive
    sensor_diameter_mm: Positive
    sensor_length_mm: Positive
    bore_mm: Positive
    bolt_circle_mm: Positive
    hole_mm: Positive
    thickness_mm: Positive
    gap_mm: Positive
    min_sun_elevation_deg: float = Field(ge=0, lt=90)
    rings: int = Field(ge=3, le=24)
    wind_m_s: Nonnegative
    max_bias_C: Positive


def solve(s, o):
    from .cad import cut, cylinder, export

    r, b, c, t, h = (
        s.outer_diameter_mm / 2,
        s.bore_mm / 2,
        s.bolt_circle_mm / 2,
        s.thickness_mm,
        s.hole_mm / 2,
    )
    require(
        min(
            t,
            h,
            s.gap_mm,
            c - b - h,
            r - c - h,
            b - s.sensor_diameter_mm / 2,
            c * sqrt(3) - 2 * h,
        )
        >= 0.5,
        "Invalid sensor or fastener clearance",
    )
    height = s.rings * (t + s.gap_mm)
    require(height > s.sensor_length_mm, "Invalid sensor length for stack")
    slope = tan(radians(s.min_sun_elevation_deg))
    # Radial ray toward the sun between rods, sensor starting at lid underside.
    exposed = (r - b) * slope < s.gap_mm and (
        r - s.sensor_diameter_mm / 2
    ) * slope < s.sensor_length_mm
    lid = cylinder(0, 0, 0, r, t)
    for i in range(3):
        angle = i * 2 * pi / 3
        lid = cut(lid, cylinder(c * cos(angle), c * sin(angle), -1, h, t + 2))
    lid_volume = export(o, "lid", lid)
    ring_volume = export(o, "ring", cut(lid, cylinder(0, 0, -1, b, t + 2)))
    o.text(
        "assembly.txt",
        f"One solid-center lid above {s.rings} rings. Fit {3 * s.rings} spacers of length {s.gap_mm} mm on three tie rods. Center sensor below lid. Check spacer OD and cable routing. Check side sunlight and reflected heat.",
    )
    o.table(
        "comparison",
        [
            {
                "air_m_s": s.wind_m_s,
                "period": p,
                "trial": i,
                "max_abs_bias_C": s.max_bias_C,
                "shield_C": "",
                "shaded_reference_C": "",
                "difference_C": "",
                "within_limit": "",
            }
            for p in ["morning", "noon", "afternoon"]
            for i in range(1, 4)
        ],
    )
    return o.result(
        "rework"
        if exposed
        else "still air test required"
        if not s.wind_m_s
        else "reference test required",
        {
            "stack_mm": height + t,
            "solid_mm3": lid_volume + s.rings * ring_volume,
            "wind_m_s": s.wind_m_s,
            "allowable_abs_bias_C": s.max_bias_C,
            "direct_sun_path": exposed,
            "bias_verified": False,
        },
        "Radial ray at minimum elevation with sensor top flush below lid. Direct path requires rework. Passive open stack. No temperature prediction. Compare simultaneous stabilized readings against a calibrated shaded reference at the same height. Record actual airflow. Require absolute differences within the specified bias on all trials. Repeat with sensors exchanged.",
    )
