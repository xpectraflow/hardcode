"""Fixture-only, bounded power-curve screening for a civil imaging mission."""

import itertools
import json
import math
import sys
from fractions import Fraction
from pathlib import Path


def positive(value):
    if type(value) not in (float, int) or not math.isfinite(value) or value <= 0:
        raise ValueError("Expected a positive finite measurement")
    return value


def power(curve, mass):
    for (a, low), (b, high) in itertools.pairwise(curve):
        if a <= mass <= b:
            return low + (high - low) * (mass - a) / (b - a)
    raise ValueError("outside fixture power curve")


def evaluate(scenario, variant):
    fixed = {
        "payload": scenario["payload_kg"],
        "frame": variant["frame_kg"],
        "drive": variant["drive_kg"],
        "aux": scenario["aux_kg"],
    }
    mass = sum(positive(v) for v in fixed.values())
    curve = variant["curve_kg_w"]
    if len(curve) < 2 or any(
        positive(x) >= positive(y) or positive(u) > positive(v)
        for (x, u), (y, v) in itertools.pairwise(curve)
    ):
        raise ValueError("nonmonotonic fixture")
    energy_density = positive(variant["usable_wh_kg"])
    if variant["bus"] != scenario["bus"] or not scenario["bus"]:
        raise ValueError("incompatible electrical interface")
    seconds = positive(scenario["hours"]) * 3600
    travel = positive(scenario["distance_km"]) / positive(scenario["speed_kmh"]) * 3600
    if scenario.get("over_budget", travel > seconds):
        raise ValueError("transit exceeds duration")
    travel = min(travel, seconds)
    # Start at the lowest loaded mass covered by both the pack and the curve.
    battery = max(0, curve[0][0] - mass)
    pack_limit = positive(variant["max_pack_kg"])
    upper = min(pack_limit, curve[-1][0] - mass)
    if battery > upper:
        raise ValueError("outside fixture power curve")
    for iteration in range(1, 65):
        demand = power(curve, mass + battery)
        phases = [
            {
                "id": "travel",
                "seconds": travel,
                "watts": demand * 1.15 + positive(scenario["payload_w"]),
            }
        ]
        if travel < seconds:
            phases.append(
                {
                    "id": "stationary",
                    "seconds": seconds - travel,
                    "watts": demand + scenario["payload_w"],
                }
            )
        used = sum(p["seconds"] * p["watts"] / 3600 for p in phases)
        required = used / energy_density
        if 0 <= battery - required <= 1e-6:
            break
        # Conservative rounding keeps the estimated capacity above demand.
        if required > upper:
            raise ValueError(
                "pack mass limit"
                if upper == pack_limit
                else "outside fixture power curve"
            )
        battery = min(required + 1e-7, upper)
    else:
        raise ValueError("mass and energy did not converge")
    fixed["battery"] = battery
    return {
        "parts": [{"id": k, "mass_g": v * 1000} for k, v in fixed.items()],
        "requiredIds": list(fixed),
        "massKg": mass + battery,
        "energyWh": used,
        "capacityWh": battery * energy_density,
        "phases": phases,
        "iterations": iteration,
        "residualKg": battery - required,
        "passed": True,
    }


def screen(data):
    if data["mode"] != "fixture":
        raise ValueError("Only synthetic scenarios supported")
    variants = data["variants"]
    if len({v["id"] for v in variants}) != len(variants):
        raise ValueError("duplicate candidate")
    results = []
    for variant in variants:
        try:
            result = evaluate(data["scenario"], variant)
        except ValueError as exc:
            result = {"passed": False, "constraint": str(exc)}
        results.append({"id": variant["id"], **result})
    passing = [r for r in results if r["passed"]]
    return {
        "mode": "fixture",
        "candidates": results,
        "preferred": min(passing, key=lambda r: r["massKg"])["id"] if passing else None,
        "limitations": [
            "Uncalibrated synthetic curves at one nominal condition",
            "Continuous pack estimate, no discrete selection",
            "No flight or manufacturing validation",
        ],
    }


if __name__ == "__main__":
    raw = Path(sys.argv[1]).read_text(encoding="utf-8")
    from .verify_release import decode_json

    data = decode_json(raw.encode())
    precise = json.loads(raw, parse_float=Fraction)["scenario"]
    data["scenario"]["over_budget"] = (
        precise["distance_km"] > precise["hours"] * precise["speed_kmh"]
    )
    print(
        json.dumps(
            screen(data),
            allow_nan=False,
        )
    )
