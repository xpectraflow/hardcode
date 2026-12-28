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
