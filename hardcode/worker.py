"""Execute a single engineering request. Keep stdout reserved for JSON."""

import json
import os
import sys
from pathlib import Path

from .cad import Build123d, FreeCAD
from .models import Plate
from .providers import Beam, Catalog, Odoo


def perform(request):
    plate = Plate.model_validate(request["plate"])
    match request["operation"]:
        case "cad":
            folder = Path(request["folder"])
            provider = {"freecad": FreeCAD, "build123d": Build123d}[request["cad"]]()
            return provider.build(plate, folder)
        case "analysis":
            return Beam().evaluate(plate, request["load"])
        case "inventory":
            source = {
                "catalog": lambda: Catalog(
                    request["catalogSnapshot"].encode()
                    if "catalogSnapshot" in request
                    else Path(os.getenv("HARDCODE_STOCK", "examples/stock.json"))
                ),
                "odoo": Odoo,
            }[request["inventory"]]()
            part = source.lookup(plate.sku)
            return part.model_dump() if part else None
        case _:
            raise ValueError("Unknown operation")


if __name__ == "__main__":
    print(json.dumps(perform(json.loads(sys.stdin.buffer.read())), allow_nan=False))
