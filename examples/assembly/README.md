# Synthetic civil imaging payload fixture

This bench fixture exercises a FreeCAD round trip for a rectangular frame, a bridging mount plate with four bolt holes, and a simplified purchased imaging sensor envelope. Its dimensions are synthetic. The fixture has no measured reference assembly or performance calibration.

Run from the repository root with Python 3.12 and FreeCADCmd. Set `FREECAD_CMD` to the executable path if FreeCADCmd is outside `PATH`.

```powershell
$env:FREECAD_CMD = 'D:/Projects/.tools/FreeCAD 26.3/bin/freecadcmd.exe'
$env:ASSEMBLY_PYTHON = 'D:/Projects/Hardcode/.venv/Scripts/python.exe'
& $env:ASSEMBLY_PYTHON -m hardcode.assembly examples/assembly/fixture.json ./assembly-attempt-1
node --test tests/assembly.test.mjs
```

The CLI takes `<spec.json> <new-folder>`. The parent directory must exist. On completed verification it prints the contents of `report.json` and exits `0` on pass or `1` on a failed check. Invalid input, an existing output folder, and execution errors exit `2`. After the CLI claims an output folder, it preserves the attempt's artifacts and diagnostics there. For a corrected attempt, use a new folder. To retain test artifacts, set `ASSEMBLY_EVIDENCE_DIR` to an existing directory before running Node.

## Input and geometry

| Field | Meaning |
| --- | --- |
| `fixture` | Literal `synthetic-civil-imaging-payload` |
| `frame_mm`, `mount_mm`, `sensor_mm` | X length, Y width, Z thickness of each outer envelope |
| `opening_mm` | X and Y dimensions of the centered frame opening |
| `bolt_pattern_mm` | X and Y hole pitches and common bore diameter for both made parts |
| `mount_offset_mm` | XYZ offset from the center of the frame's top face |
| `sensor_offset_mm` | XYZ offset from the center of the mount's top face |
| `bom` | One unit of each part ID in the reference fixture. `frame` and `mount` are `make`, and `sensor` is `buy`. |

Coordinates are in millimetres. The frame bottom is at Z = 0. The two sets of four bolt holes run along Z. The plate bridges the frame opening, with its holes positioned to align with holes in the frame rails. The native document's `Parameters` object drives dimensions, bore locations, and assembly positions through FreeCAD expressions. This fixture uses one centered rectangular opening and a symmetric bolt pattern.

## Output and verification

- `assembly.FCStd` contains the parametric parts. `assembly.step` and `parts/{frame,mount,sensor}.step` preserve assembly coordinates. `preview.stl` is a lightweight mesh.
- `drawings/{frame,mount}.svg` give top views, overall sizes, thickness, and hole locations and diameters. Hole coordinates use the lower-left of each view as the origin.
- `spec.json`, `bom.json`, `freecad.log`, and `worker-report.json` capture the attempt. `report.json` lists check results, FreeCAD version, and SHA-256 hashes of the emitted artifacts.
- The worker closes and reopens the native document, verifies solid counts, bounds, volumes, and through-bores against the fixture, and probes the frame opening. It re-reads the assembly and per-part STEP exports, matching assembly solids one-to-one with native parts and checking geometry by solid intersection.
- The mount check measures seating gap and bore alignment. The interference check measures pairwise overlap and permits zero-volume contact. Numerical tolerances are `0.00001 mm` for lengths and `0.0001 mm³` for volumes. The BOM check reports quantity and decision mismatches and orphan rows.

The checks cover fixture geometry only. Drawing dimensions are nominal. Fasteners, tolerance stacks, material and mass calibration, structural performance, and manufacturing qualification require separate evidence.
