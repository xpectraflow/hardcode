from pydantic import Field

from . import Nonnegative, Positive, Spec, distinct


class Input(Spec):
    ratios: list[Positive] = Field(min_length=2, max_length=24)
    steps_per_rev: int = Field(ge=1, le=100000)
    microsteps: int = Field(ge=1, le=1024)
    efficiency: float = Field(gt=0, le=1)
    motor_Nm: Positive
    load_kg: Positive
    imbalance_mm: Nonnegative
    exposure_s: Positive
    clock_ppm: Nonnegative
    mechanism_error_arcsec: Nonnegative
    allowed_trail_arcsec: Positive
    max_pulse_hz: Positive


def solve(s, o):
    distinct(s.ratios)
    day = 86164.09
    revolution = 360 * 3600
    torque = s.load_kg * 9.80665 * s.imbalance_mm / 1000
    rate_error = revolution / day * s.clock_ppm / 1e6
    rows = []
    for ratio in s.ratios:
        steps = s.steps_per_rev * s.microsteps * ratio
        pulse = steps / day
        fast = pulse * (1 + s.clock_ppm / 1e6)
        margin = s.motor_Nm * ratio * s.efficiency - torque
        quantum = revolution / steps
        trail = quantum + s.mechanism_error_arcsec + rate_error * s.exposure_s
        rows.append(
            {
                "ratio": ratio,
                "pulse_hz": pulse,
                "max_actual_hz": fast,
                "torque_margin_Nm": margin,
                "step_arcsec": quantum,
                "drift_arcsec": rate_error * s.exposure_s,
                "mechanism_arcsec": s.mechanism_error_arcsec,
                "trail_bound_arcsec": trail,
                "within_budget": trail <= s.allowed_trail_arcsec
                and margin >= 0
                and fast <= s.max_pulse_hz,
            }
        )
    o.table("drive", rows)
    return o.result(
        "candidate" if any(r["within_budget"] for r in rows) else "rework",
        rows,
        "Ideal sidereal drive at celestial equator. One microstep of phase span plus worst clock drift and supplied peak-to-peak mechanical error. Assumes exact alignment and uniform steps. Static imbalance only. Measure periodic error, friction, flex and trails under load.",
    )
