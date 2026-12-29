from math import atan2, cos, degrees, hypot, sin

from pydantic import Field

from . import Positive, Spec, require
from .draw import plot


class Input(Spec):
    track_half_mm: Positive
    upright_mm: Positive
    travel_mm: Positive
    joint_swing_limit_deg: Positive
    upper_pivots_mm: list[list[float]] = Field(min_length=2, max_length=2)


def solve(s, o):
    a, h, t = s.track_half_mm, s.upright_mm, s.travel_mm
    require(
        all(len(p) == 2 and 0 <= p[0] < a and p[1] > 0 for p in s.upper_pivots_mm),
        "Invalid pivot",
    )
    series = []
    rows = []
    result = []
    for x, y in s.upper_pivots_mm:
        b = hypot(a - x, h - y)
        points = []
        warnings = []
        for i in range(-20, 21):
            z = t * i / 20
            # Axle at upright midpoint. Newton solve the two arm length constraints.
            u, c = a, 0
            for _ in range(30):
                sx = h * sin(c) / 2
                sy = h * cos(c) / 2
                lx, ly = u - sx, h / 2 + z - sy
                ux, uy = u + sx - x, h / 2 + z + sy - y
                f, g = lx * lx + ly * ly - a * a, ux * ux + uy * uy - b * b
                if max(abs(f), abs(g)) < 1e-7:
                    break
                p, q = 2 * lx, 2 * (-lx * sy + ly * sx)
                r, v = 2 * ux, 2 * (ux * sy - uy * sx)
                det = p * v - q * r
                require(abs(det) > 1e-8, "Invalid singular linkage")
                u -= (v * f - q * g) / det
                c -= (p * g - r * f) / det
            else:
                raise ValueError("Invalid motion, linkage did not close")
            require(lx > 0 and ux > 0 and abs(c) < 1.5, "Invalid linkage branch")
            lower = atan2(ly, lx)
            upper = atan2(uy, ux) - atan2(h - y, a - x)
            swing = degrees(max(abs(lower + c), abs(upper + c)))
            if swing > s.joint_swing_limit_deg:
                warnings.append(z)
            rows.append(
                {
                    "layout": len(series) + 1,
                    "travel_mm": z,
                    "center_x_mm": u,
                    "camber_deg": degrees(c),
                    "joint_swing_deg": swing,
                    "warning": swing > s.joint_swing_limit_deg,
                }
            )
            points.append((z, degrees(c)))
        series.append((f"Layout {len(series) + 1}", points))
        result.append(
            {
                "bump_deg": points[-1][1],
                "droop_deg": points[0][1],
                "warning_at_mm": warnings,
            }
        )
    o.table("sweep", rows)
    plot(
        o,
        "camber",
        "Wheel travel (mm)",
        "Camber, positive outboard (degrees)",
        series,
        [r["warning_at_mm"] for r in result],
    )
    return o.result(
        "joint flags" if any(r["warning_at_mm"] for r in result) else "sampled",
        result,
        "Front view planar linkage with lower inner pivot at origin, static upright vertical. Joint swing relative to static. Samples only. No steering, compliance or clearance model.",
    )
