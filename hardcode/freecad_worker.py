"""Executed by FreeCADCmd inside an isolated candidate folder."""

import json
from pathlib import Path

import FreeCAD as App
import Part

spec = json.loads(Path("plate.json").read_text())
doc = App.newDocument("Shelf")
body = doc.addObject("Part::Box", "Plate")
body.Length = spec["length"]
body.Width = spec["width"]
body.Height = spec["thickness"]
doc.recompute()
doc.saveAs(str(Path("plate.FCStd").resolve()))
Part.export([body], str(Path("plate.step").resolve()))
App.closeDocument(doc.Name)

# Validate the interchange file independently of the in-memory source document.
shape = Part.read(str(Path("plate.step").resolve()))
if len(shape.Solids) != 1 or not shape.isValid():
    raise ValueError("Expected one valid solid")
bounds = shape.BoundBox
shape.exportStl(str(Path("preview.stl").resolve()))
Path("inspection.json").write_text(
    json.dumps(
        {
            "extents_mm": [bounds.XLength, bounds.YLength, bounds.ZLength],
            "volume_mm3": shape.Volume,
        }
    )
)
