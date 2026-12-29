# Fabrication screening for the synthetic imaging fixture

Run the assembly workflow first. Use its output directory as the input to the factory CLI. The CLI uses the public supplier evidence recorded in [suppliers.json](suppliers.json) and runs offline.

```powershell
$python = 'D:/Projects/Hardcode/.venv/Scripts/python.exe'
& $python -B -m hardcode.factory <assembly-output-dir> <new-output-dir> --city Bengaluru
& $python -B -m hardcode.factory <assembly-output-dir> <another-new-output-dir> --city Delhi
```

Use a fresh output directory outside the assembly directory for each run. Its parent must exist. The CLI prints the same JSON written to `report.json`.

| Exit | Status | Output |
| --- | --- | --- |
| `0` | `shortlisted` | Supplier packet and local `UNSENT-rfq.md`. All made parts passed the public envelope screen and have no known published mismatch. |
| `1` | `gaps` | Valid assembly inputs produce a packet with supplier gaps. Missing, changed, or invalid assembly inputs produce a diagnostic report without a packet. |
| `2` | `error` | Invalid invocation, an existing attempt folder, or a filesystem error. A report is written if the CLI claimed the folder and can still write to it. |

The packet copies the verified SVG and STEP files for the made parts, lists the make/buy BOM, and includes source and attachment SHA-256 digests. The CLI verifies the T09 manifest, cross-checks its FreeCAD worker report, compares the BOM with the assembly specification, and checks the SVG structure and nominal callouts. The simplified sensor stays a buy item with an open sourcing gap. Review the packet and approve the quote assumptions before sharing the draft.

## Quote assumptions and supplier evidence

The fixture uses a provisional CNC milling and drilling process, 6061-T6 plate, ±0.10 mm general dimensions, and ±0.05 mm bore diameters and XY locations. These are proposed quoting requirements. The upstream report's numerical tolerances serve FreeCAD verification. The stock estimate adds the general positive tolerance and 2, 2, and 1 mm total allowance in X, Y, and Z. The setup reserves another 20, 20, and 30 mm respectively. The screen compares both in-plane orientations against the published XY table and XYZ travel.

- Alpha Precision Inc publishes table and travel data for its three-axis machining centres in Bengaluru. The reference fixture screens within the listed dimensions. Alloy and stock, workholding and cutter access, achievable tolerance, finish, inspection and one-off quantity remain open. [Alpha Precision Inc facilities](https://alphaprecisioninc.co.in/about.html)
- Vimal Engineering Works advertises aluminium milling and a tolerance range in Delhi. The applicable milling listing gives a 200-piece minimum and omits XYZ travel. The two-piece milling order fails that minimum. The page mentions prototypes under other services, so applicability to these parts remains unknown. [Vimal Engineering Works CNC milling listing](https://www.vimalengineeringworks.com/cnc-machining-services.html)

Supplier confirmation, current availability, prices, lead times and delivery are unknown. The frame opening requires a supplier proposal for the internal corner radius. The packet provides provisional inspection requests. It leaves tooling, tolerance stack, process qualification and production release open.

## Verification

```powershell
$env:FACTORY_PYTHON = 'D:/Projects/Hardcode/.venv/Scripts/python.exe'
$env:FACTORY_ASSEMBLY_ROOT = 'D:/Projects/Hardcode'
$env:FREECAD_CMD = 'D:/Projects/.tools/FreeCAD 26.3/bin/freecadcmd.exe'
node --test tests/factory.test.mjs
```

The tests run the actual assembly CLI from `FACTORY_ASSEMBLY_ROOT`, or the current checkout when that variable is unset. Set `FACTORY_EVIDENCE_DIR` to an existing folder to keep the generated artifacts.
