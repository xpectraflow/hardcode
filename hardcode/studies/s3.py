from . import Nonnegative, Positive, Spec, dec, require
from .draw import drawing


class Input(Spec):
    desk_mm: Positive
    jaw_min_mm: Nonnegative
    jaw_max_mm: Positive
    pad_mm: Positive
    switch_diameter_mm: Positive
    reach_mm: Positive
    lock_torque_Nm: Positive
    lever_mm: Positive
    available_force_N: Positive


def solve(s, o):
    require(s.jaw_max_mm > s.jaw_min_mm, "Invalid jaw range")
    stack = dec(s.desk_mm) + 2 * dec(s.pad_mm)
    force = s.lock_torque_Nm * 1000 / s.lever_mm
    fit = dec(s.jaw_min_mm) < stack < dec(s.jaw_max_mm)
    stack = float(stack)
    adjust = force <= s.available_force_N
    r = s.switch_diameter_mm / 2
    require(s.reach_mm > r, "Invalid switch overlap with pivot")
    drawing(
        o,
        "mount",
        "Tool-free arm from desk edge",
        s.reach_mm + r,
        2 * r,
        [("Arm", 0, r * 0.9, s.reach_mm, 0.2 * r)],
        [f"Jaw opening {stack} mm including pads. Lever radius {s.lever_mm} mm."],
        [(s.reach_mm, r, r)],
    )
    o.table(
        "fit",
        [
            {"check": c, "observed": "", "user_feedback": ""}
            for c in [
                "Verify pad contact and desk edge clearance",
                "Check arm holding torque under actual switch press",
                "Check lever travel and pinch points",
                "Reposition with preferred hand without tools",
                "Activate without unintended movement",
                "Check cable slack at both limits",
            ]
        ],
    )
    return o.result(
        "fit trial" if fit and adjust else "rework",
        {
            "opening_mm": stack,
            "desk_fits": fit,
            "hand_force_N": force,
            "adjustable": adjust,
        },
        "Pivot arm and padded edge clamp. Assumes uncompressed pads and perpendicular hand force at full lever radius. Measure breakaway force, clamp retention and individual comfort before use.",
    )
