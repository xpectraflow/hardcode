from math import sqrt

from pydantic import Field

from . import Name, Positive, Spec, dec, distinct


class Duct(Spec):
    id: Name
    width_mm: Positive
    height_mm: Positive
    total_loss_K: Positive


class Input(Spec):
    density_kg_m3: Positive
    pressure_budget_Pa: Positive
    air_cp_J_kgK: Positive
    air_rise_K: Positive
    required_W: Positive
    ducts: list[Duct] = Field(min_length=2, max_length=8)


def solve(s, o):
    distinct([d.id for d in s.ducts])
    rows = []
    for d in s.ducts:
        area = d.width_mm * d.height_mm / 1e6
        velocity = sqrt(2 * s.pressure_budget_Pa / (s.density_kg_m3 * d.total_loss_K))
        mass = s.density_kg_m3 * velocity * area
        flux = (
            dec(d.width_mm)
            * dec(d.height_mm)
            / 1000000
            * dec(s.air_cp_J_kgK)
            * dec(s.air_rise_K)
        )
        heat2 = (
            2
            * dec(s.pressure_budget_Pa)
            * dec(s.density_kg_m3)
            * flux**2
            / dec(d.total_loss_K)
        )
        heat = float(heat2.sqrt())
        rows.append(
            {
                "id": d.id,
                "area_m2": area,
                "speed_m_s": velocity,
                "mass_kg_s": mass,
                "air_capacity_W": heat,
                "required_Pa": s.pressure_budget_Pa * (s.required_W / heat) ** 2,
                "meets_air_budget": heat2 >= dec(s.required_W) ** 2,
            }
        )
    o.table("ducts", rows)
    return o.result(
        "compare" if any(r["meets_air_budget"] for r in rows) else "rework",
        rows,
        "Steady incompressible flow. Each total K includes core and duct at inlet velocity. Assumes constant pressure and air temperature rise. Air capacity alone cannot establish cooling. Measure fan curve, core transfer, recirculation and pressure losses.",
    )
