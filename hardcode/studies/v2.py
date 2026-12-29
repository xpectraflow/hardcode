from pydantic import Field

from . import Name, Nonnegative, Positive, Spec, distinct, require


class Input(Spec):
    source_signals: list[Name] = Field(min_length=2, max_length=32)
    destination_signals: list[Name]
    target_pins: list[int]
    routes_mm: list[Positive]
    service_each_end_mm: Nonnegative


def solve(s, o):
    n = len(s.source_signals)
    require(
        all(v.strip() == v for v in s.source_signals + s.destination_signals),
        "Invalid whitespace in signal",
    )
    distinct(s.source_signals)
    distinct(s.destination_signals)
    require(
        sorted(s.source_signals) == sorted(s.destination_signals)
        and sorted(s.target_pins) == list(range(1, n + 1))
        and len(s.routes_mm) == n,
        "Invalid pin map or routes",
    )
    rows = []
    checks = []
    diagram = []
    for i, (signal, pin, length) in enumerate(
        zip(s.source_signals, s.target_pins, s.routes_mm, strict=True), 1
    ):
        ref = s.destination_signals.index(signal) + 1
        rows.append(
            {
                "source": i,
                "signal": signal,
                "target": pin,
                "expected": ref,
                "match": pin == ref,
                "cut_mm": length + 2 * s.service_each_end_mm,
            }
        )
        diagram.append(
            f"J1.{i}  {signal:<48}  --> J2.{pin}  [{s.destination_signals[pin - 1]}]"
        )
        for j in range(1, n + 1):
            checks.append(
                {
                    "source": i,
                    "target": j,
                    "expected": "closed" if j == ref else "open",
                    "observed": "",
                }
            )
    o.text("pin-map.txt", "\n".join(diagram))
    o.table("cut-list", rows)
    o.table("continuity", checks)
    return o.result(
        "consistent" if all(r["match"] for r in rows) else "pin mismatch",
        rows,
        "One-to-one unpowered harness documentation. Continuity expectations derive from connector definitions, not the proposed wires. No splices, live electrical tests or rating checks.",
    )
