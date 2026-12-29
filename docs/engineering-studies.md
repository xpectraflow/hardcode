# Run a component study

After the [Windows setup](../README.md), run `node src/studio.ts` from the checkout. Open [Studies](http://127.0.0.1:4173/studies.html) and select an example. Each starts with editable synthetic data. You can also choose a project on the brief page and follow the link to its example inputs. The interview records intent separately. Review all dimensions and assumptions before applying the example to your own work.

For a first exercise, select **A2**. The radial plug intersects the battery. Run it, read the interference list and open the section drawing. Change the port center Z to 68 mm. The old result clears. Run again to obtain the shell STEP and STL. A candidate means this envelope check passed. Measure the actual stack, cable bend, fasteners, supports and printer allowances before using the geometry.

## CLI and evidence

```powershell
node src/studies.ts list
node src/studies.ts example A2
$source = "examples/studies/A2.json"
$first = node src/studies.ts run $source | ConvertFrom-Json
node src/studies.ts inspect $first.folder $source
$draft = Get-Content -Raw $source | ConvertFrom-Json
$draft.inputs.port_center_z_mm = 68
$draft.basis = "user-unverified"
$edited = Join-Path (Split-Path $first.folder) "my-port.json"
$draft | ConvertTo-Json -Depth 16 | Set-Content -Encoding utf8 $edited
node src/studies.ts inspect $first.folder $edited
$second = node src/studies.ts run $edited | ConvertFrom-Json
node src/studies.ts inspect $second.folder $edited
```

The middle inspection exits 2 because the source bytes changed. The last inspection exits 0. Each successful calculation has its own directory under `HARDCODE_RUNS/projects` (default `runs/projects`). Inspect checks artifact and optional source hashes against a local manifest. Keep the original manifest for independent verification. Local hashes establish consistency with that manifest. They do not certify its author or the physics. A completed run exits 0 even when its engineering decision is rework. Invalid input exits 1. The runner reports validation errors and removes its unpublished staging directory. Correct the input and start a fresh run.

## What each example can decide

| Project | Evidence available | More work before use |
|---|---|---|
| A1 · Vibration isolation | Sampled transmissibility, sag, resonance warnings | Measure stiffness, damping and full spectrum. Frequencies are individual lines |
| A2 · Payload shell | Axial section, interference and conditional CAD | Confirm the real component envelopes |
| A3 · Force sensor | Range, two-reading uncertainty and calibration sheet | Measure drift, hysteresis and correlated noise |
| A4 · Coverage | Footprint counts and stationary compatibility | Demonstrate flight endurance, payload and operation |
| A5 · Spar test | Unloaded reference layout and two beam curves | Verify material rigidity, supports, load rating and actual deflection |
| M1 · Drill jig | Center coordinates and worst-case radial error | Measure locator and machining error |
| M2 · Gripper | Jaw sweep, friction and force window | Test slip and damage with real cups |
| M3 · Tool trays | Shelf packing and printable bin geometry | Check drawer height, tolerances and other packings if rejected |
| M5 · Shared nest | Common datums and stop travel | Confirm physical planes, probe access and seating scatter |
| V1 · Bezel | Faceplate and connector clearance | Check depth and fasteners |
| V2 · Harness | Pin diagram, cut list and independent continuity checklist | Verify physical pins, electrical ratings and routing |
| V3 · Suspension | Planar arm closure and joint flags at 41 positions per layout | Resolve 3D travel, collisions and steering |
| V4 · Radiator | Air energy and pressure budget by duct | Measure loss coefficients and actual heat exchanger performance |
| V5 · Cockpit | Reach intervals and stops accounting for scatter | Check actual seated posture and motion |
| S1 · Solar | Net energy with optimized one-axis commands and drive losses | Test real weather, actuator behavior and forecasts |
| S2 · Sensor carrier | Slotted plate, minimum mesh opening and experiment sheet | Print and measure fit, then run the course |
| S3 · Switch holder | Padded clamp fit, lever force and user checklist | Measure retention and conduct an individual fit trial |
| S4 · Weather shield | Lid, rings, radial sun path and comparison sheet | Test radiation and thermal bias across exposures and airflow |
| S5 · Star tracker | Ratio, drift, pulse and torque budgets | Measure backlash, alignment, step errors and trails |

The original [M4 shelf](engineer-projects.md#engineering-evidence) uses its own thickness, stock and FreeCAD workflow. These studies do not infer requirements from interview text, purchase components, perform physical validation or authorize manufacture.

## Reproduce

Run `node scripts/evaluate-studies.mjs` to exercise all 19 CLI workflows, reviewer regressions and Studio HTTP routes. The printed evidence directory contains tests.tap, report.json and per-project traces with exact commands. Original and changed subdirectories preserve the successful calculation snapshots, including rework decisions. Each test also rejects invalid data, retries the original input and intentionally corrupts the retry copy to check stale detection. The reporter rereads the exported files and checks their hashes separately. See the [implementation ledger](studies-ledger.md) for review findings and the [20 interviews](engineer-projects.md) for the original prompt and acceptance cases.
