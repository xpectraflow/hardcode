from math import pi, sqrt

from pydantic import Field

from . import Name, Positive, Spec, distinct


class Pad(Spec):
    id: Name
    pitch_mm: Positive
    total_stiffness_N_m: Positive
    damping_ratio: Positive


class Input(Spec):
    mass_g: Positive
    frame_pitch_mm: Positive
    max_sag_mm: Positive
    max_gain: Positive
    frequencies_hz: list[Positive] = Field(min_length=1, max_length=256)
    isolators: list[Pad] = Field(min_length=2, max_length=20)


def solve(s, o):
    distinct([p.id for p in s.isolators])
    distinct(s.frequencies_hz)
    rows = []
    candidates = []
    for p in s.isolators:
        k = p.total_stiffness_N_m
        f0 = sqrt(k / (s.mass_g / 1000)) / (2 * pi)
        sag = s.mass_g * 9.80665 / k
        gains = []
        for f in s.frequencies_hz:
            r = f / f0
            q = (2 * p.damping_ratio * r) ** 2
            gain = sqrt((1 + q) / ((1 - r * r) ** 2 + q))
            gains.append(gain)
            rows.append({"id": p.id, "frequency_hz": f, "gain": gain, "ratio": r})
        risks = []
        if s.frame_pitch_mm != p.pitch_mm:
            risks.append("pitch mismatch")
        if sag > s.max_sag_mm:
            risks.append("sag")
        if max(gains) > s.max_gain:
            risks.append("gain")
        if any(abs(f / f0 - 1) <= 0.10 for f in s.frequencies_hz):
            risks.append("near resonance")
        candidates.append(
            {
                "id": p.id,
                "natural_hz": f0,
                "sag_mm": sag,
                "peak_sample_gain": max(gains),
                "risks": risks,
            }
        )
    o.table("response", rows)
    return o.result(
        "candidate" if any(not c["risks"] for c in candidates) else "rework",
        candidates,
        "Linear single-axis base excitation. Total parallel stiffness. Resonance flag within 10% of natural frequency at supplied spectral lines only. Confirm damping, travel, hole layout and measured spectra on a bench.",
    )
