import json
import os
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .models import Plate, Stock


class Beam:
    """Euler-Bernoulli static cantilever, fixed root and end force in N, mm."""

    def evaluate(self, plate: Plate, load: float):
        from scipy.linalg import solve

        length = plate.length
        inertia = plate.width * plate.thickness**3 / 12
        rigidity = 69000 * inertia  # Assumed aluminium modulus, N/mm²
        # Free end displacement and rotation after eliminating fixed root DOFs.
        stiffness = [[12, -6 * length], [-6 * length, 4 * length**2]]
        displacement, _ = solve(
            stiffness, [load * length**3 / rigidity, 0], assume_a="pos"
        )
        return {
            "deflection_mm": float(displacement),
            "stress_mpa": load * length * plate.thickness / (2 * inertia),
        }


class Catalog:
    def __init__(self, path: Path | bytes):
        from .verify_release import decode_json

        data = decode_json(path if isinstance(path, bytes) else path.read_bytes())
        self.parts = {sku: Stock.model_validate(row) for sku, row in data.items()}

    def lookup(self, sku):
        return self.parts.get(sku)


class Odoo:
    """Read-only Odoo 19. Configure a USD company using individual units."""

    def query(self, model, domain, fields):
        base = os.environ["ODOO_URL"].rstrip("/")
        if urlsplit(base).scheme != "https":
            raise ValueError("ODOO_URL requires HTTPS")
        request = Request(
            f"{base}/json/2/{model}/search_read",
            data=json.dumps({"domain": domain, "fields": fields, "limit": 2}).encode(),
            headers={
                "Authorization": "Bearer " + os.environ["ODOO_API_KEY"],
                "X-Odoo-Database": os.environ["ODOO_DB"],
                "Content-Type": "application/json",
            },
        )
        with urlopen(request, timeout=15) as response:
            return json.load(response)

    def lookup(self, sku):
        rows = self.query(
            "product.product",
            [["default_code", "=", sku]],
            ["free_qty", "standard_price", "currency_id", "uom_id"],
        )
        if not rows:
            return None
        if len(rows) != 1:
            raise ValueError(f"Ambiguous internal reference {sku}")
        row = rows[0]
        if row["currency_id"][1] != "USD" or row["uom_id"][1] not in (
            "Units",
            "Unit",
            "Unit(s)",
        ):
            raise ValueError("Expected USD per unit in Odoo")
        return Stock(available=max(0, row["free_qty"]), price_usd=row["standard_price"])
