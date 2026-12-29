from pydantic import Field

from . import Positive, Spec, require
from .draw import plot


class Input(Spec):
    span_mm: Positive
    rigidity_Nm2: list[Positive] = Field(min_length=2, max_length=2)
    max_load_N: Positive
    gauge_range_mm: Positive
    zero_reference: str = Field(min_length=1, max_length=120)


def solve(s, o):
    require(s.zero_reference.strip(), "Missing zero")
    series = []
    values = []
    rows = []
    for i, ei in enumerate(s.rigidity_Nm2):
        pts = []
        for j in range(11):
            load = s.max_load_N * j / 10
            mm = load * (s.span_mm / 1000) ** 3 / (48 * ei) * 1000
            rows.append(
                {"spar": i + 1, "load_N": load, "predicted_mm": mm, "observed_mm": ""}
            )
            pts.append((load, mm))
        series.append((f"Spar {i + 1}", pts))
        values.append(
            {
                "peak_mm": mm,
                "within_gauge": mm <= s.gauge_range_mm,
                "small_deflection": mm <= 0.01 * s.span_mm,
            }
        )
    o.table("readings", rows)
    plot(o, "deflection", "Center load (N)", "Center deflection (mm)", series)
    o.text(
        "layout.txt",
        f"Simple supports at 0 and {s.span_mm} mm. Center load and opposing gauge at {s.span_mm / 2} mm. Zero reference: {s.zero_reference}. Record gauge displacement relative to unloaded zero for both specimens.",
    )
    return o.result(
        "screened"
        if all(r["within_gauge"] and r["small_deflection"] for r in values)
        else "rework",
        values,
        "Prismatic simply supported Euler-Bernoulli beams with center point load. Predicted only. 1% span small-deflection screen. No strength or fixture rating.",
    )
