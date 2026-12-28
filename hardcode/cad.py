import json
import os
import shutil
import subprocess
from math import isclose
from pathlib import Path

from .models import Plate


class Build123d:
    def build(self, plate: Plate, folder: Path):
        from build123d import Box, export_step

        solid = Box(plate.length, plate.width, plate.thickness)
        if not export_step(solid, folder / "plate.step"):
            raise RuntimeError("STEP export failed")
        return inspect_step(plate, folder)


class FreeCAD:
    def build(self, plate: Plate, folder: Path):
        executable = (
            os.getenv("FREECAD_CMD")
            or shutil.which("FreeCADCmd")
            or shutil.which("freecadcmd")
        )
        if not executable:
            for base in (Path(".tools"), Path("/Applications")):
                candidate = base / "FreeCAD.app/Contents/Resources/bin/freecadcmd"
                if candidate.is_file():
                    executable = str(candidate)
                    break
        if not executable:
            raise RuntimeError("Set FREECAD_CMD to the FreeCAD command-line executable")
        script = Path(__file__).with_name("freecad_worker.py").resolve()
        with (folder / "freecad.log").open("w") as log:
            subprocess.run(
                [str(Path(executable).resolve()), str(script)],
                cwd=folder,
                stdout=log,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                check=True,
                timeout=300,
            )
        if not (folder / "plate.FCStd").is_file():
            raise RuntimeError("Missing native document. See freecad.log")
        inspection = folder / "inspection.json"
        if not inspection.is_file() or not (folder / "preview.stl").stat().st_size:
            raise RuntimeError("FreeCAD STEP inspection failed. See freecad.log")
        return validate_geometry(plate, **json.loads(inspection.read_text()))


def inspect_step(plate: Plate, folder: Path):
    from build123d import export_stl, import_step

    solid = import_step(folder / "plate.step")
    dims = list(solid.bounding_box().size)
    if len(solid.solids()) != 1 or not solid.is_valid:
        raise ValueError("Expected one valid solid")
    geometry = validate_geometry(plate, dims, solid.volume)
    if not export_stl(solid, folder / "preview.stl"):
        raise RuntimeError("Preview export failed")
    return geometry


def validate_geometry(plate: Plate, extents_mm: list[float], volume_mm3: float):
    expected = [plate.length, plate.width, plate.thickness]
    if not all(
        isclose(a, b, abs_tol=1e-5) for a, b in zip(extents_mm, expected, strict=True)
    ):
        raise ValueError("STEP extents disagree with candidate")
    if not isclose(
        volume_mm3, plate.length * plate.width * plate.thickness, rel_tol=1e-7
    ):
        raise ValueError("Beam model requires a solid rectangular section")
    return {"extents_mm": extents_mm, "volume_mm3": volume_mm3}
