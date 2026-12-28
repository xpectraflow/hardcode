# Hardcode

Local mechanical engineering controllers with a CLI and an MCP server. [Architecture and expansion plan](ARCHITECTURE.md)

## Run the shelf example

Use Node.js 22.18+ (native TypeScript), npm, uv and Python 3.12. Run these commands from the repository root. The coordinator launches the Python interpreter in the project's .venv directly.

```sh
npm ci
uv sync --locked --python 3.12
node src/main.ts tools
node src/main.ts run examples/shelf.json --cad build123d
node src/main.ts inspect RUN_ID
npm test
npm run check
uv run python -m ruff check
uv run python -m pytest -q
```

The old `uv run python -m hardcode` command forwards arguments to Node. Replace RUN_ID with the returned id. Inspect runs/RUN_ID for state, events, StrictDoc requirements, and per-revision STEP, STL, analysis and BOM files. To render the requirements, run `uvx strictdoc@0.33.1 export runs/RUN_ID/requirements.sdoc`.

The fixture is an idealized aluminium plate with a fixed end and a transverse tip load. The first two options exceed 2 mm of deflection, the 8 mm option is unavailable and the 10 mm option meets the four example checks. The SciPy solver uses one linear Euler–Bernoulli beam element, E = 69,000 MPa. It omits self-weight, joint compliance, local effects and physical validation. The catalog is synthetic. Acceptance records a local review of this study only.

After reviewing, use `node src/main.ts review RUN_ID accepted "reason"` or substitute `rejected`. To propose a different design, rerun with revised JSON. Previous evidence stays in its own directory.

## Run with FreeCAD

The default adapter needs FreeCADCmd on PATH or an absolute executable path in `FREECAD_CMD`. On macOS the controller also checks `.tools/FreeCAD.app` and `/Applications/FreeCAD.app`. Run `node src/main.ts run examples/shelf.json` to generate an editable FCStd document alongside the other artifacts.

FreeCAD reopens STEP with its own Part module and exports the STL preview. build123d uses its own geometry bindings. Both paths verify one valid solid, dimensions and volume before dispatching analysis.

The Windows Python 3.12 lock uses build123d 0.10.0 and ocp-gordon 0.1.17 with OpenCascade 7.8. This combination works on Arush, where Application Control blocked the newer native bindings.

On Windows with Application Control, use a signed Python.org installation if the default virtual environment launcher is blocked. Before syncing in a new checkout, run `py -3.12 -m venv --without-pip .venv`. If the StrictDoc executable launcher is blocked, run `uvx --python 3.12 --from strictdoc@0.33.1 python -m strictdoc.cli.main export runs/RUN_ID/requirements.sdoc`.

In Windows PowerShell, set `FREECAD_CMD` to the actual path of your installed executable and run the integration test.

```powershell
$env:FREECAD_CMD = 'C:\path\to\FreeCADCmd.exe'
$env:TEST_FREECAD = '1'
uv run --locked python -m pytest -q
```

On macOS or Linux, run `TEST_FREECAD=1 uv run --locked python -m pytest -q tests/test_freecad.py`.

## Agent integration

Configure a local stdio MCP client to launch `node src/main.ts mcp` with the repository root as its working directory. Pass `FREECAD_CMD` and any `HARDCODE_*` overrides through the client's environment. Use `node` directly to keep npm output off `stdout`. A client can call capabilities, design, inspect_run, handoff and inbox. The design operation waits for the study. Separate clients can ask and reply on completed revisions using a shared run ID, revision number and unique request IDs. Messages record the STEP digest and reject cross-revision replies. The sender and recipient are self-declared roles. The application does not launch AI models.

For example, after a design, send a handoff with sender systems, recipient procurement, revision 3, message "Check availability" and request_id q1. The procurement client reads inbox, inspects the BOM via inspect_run, and replies on revision 3 with reversed roles, request_id r1 and reply_to q1. A message is advisory. A changed design requires a new study.

## Stock providers

HARDCODE_STOCK selects a local JSON catalog. HARDCODE_RUNS selects the artifact directory. For an Odoo 19 environment, configure ODOO_URL (HTTPS), ODOO_DB and ODOO_API_KEY in the process environment and pass --inventory odoo. This requires external API access, inventory fields and permission to read costs. Exact internal references such as AL-300x100x10 must be unique. The adapter uses free_qty and standard_price for a USD company with unit quantities. Standard cost is an estimate, distinct from a live supplier quote. No procurement write operations are exposed.

[Odoo JSON-2 API](https://www.odoo.com/documentation/19.0/developer/reference/external_api.html) · [FreeCAD](https://github.com/FreeCAD/FreeCAD) · [build123d](https://github.com/build123d/build123d) · [StrictDoc](https://github.com/strictdoc-project/strictdoc)
