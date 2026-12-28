# Hardcode

Local mechanical engineering controllers with a CLI and an MCP server. [Architecture and expansion plan](ARCHITECTURE.md)

## Run the shelf example

From this directory, use uv with Python 3.12 on macOS or Linux.

```sh
uv sync --locked
uv run python -m hardcode tools
uv run python -m hardcode run examples/shelf.json
uv run python -m hardcode run examples/shelf.json --cad build123d
uv run python -m hardcode inspect RUN_ID
uv run python -m pytest -q
TEST_FREECAD=1 uv run python -m pytest -q tests/test_freecad.py
```

The default adapter needs FreeCADCmd on PATH or an absolute executable path in FREECAD_CMD. On macOS the controller also checks .tools/FreeCAD.app and /Applications/FreeCAD.app. The build123d option runs entirely from the locked Python dependencies. Replace RUN_ID with the returned id. Inspect runs/RUN_ID for state, events, StrictDoc requirements, and per-revision STEP, STL, analysis and BOM files. FreeCAD adds an editable FCStd document. To render the requirements, run `uvx strictdoc@0.33.1 export runs/RUN_ID/requirements.sdoc`.

The fixture is an idealized aluminium plate with a fixed end and a transverse tip load. The first two options exceed 2 mm of deflection, the 8 mm option is unavailable and the 10 mm option meets the four example checks. The SciPy solver uses one linear Euler–Bernoulli beam element, E = 69,000 MPa. It omits self-weight, joint compliance, local effects and physical validation. The catalog is synthetic. Acceptance records a local review of this study only.

After reviewing, use `uv run python -m hardcode review RUN_ID accepted "reason"` or substitute `rejected`. To propose a different design, rerun with revised JSON. Previous evidence stays in its own directory.

## Agent integration

Configure a local stdio MCP client to launch `uv --directory /absolute/path/to/hardcode run --locked python -m hardcode mcp`. A client can call capabilities, design, inspect_run, handoff and inbox. The design operation waits for the study. Separate clients can ask and reply on completed revisions using a shared run ID, revision number and unique request IDs. Messages record the STEP digest and reject cross-revision replies. The sender and recipient are self-declared roles. The application does not launch AI models.

For example, after a design, send a handoff with sender systems, recipient procurement, revision 3, message "Check availability" and request_id q1. The procurement client reads inbox, inspects the BOM via inspect_run, and replies on revision 3 with reversed roles, request_id r1 and reply_to q1. A message is advisory. A changed design requires a new study.

## Stock providers

HARDCODE_STOCK selects a local JSON catalog. HARDCODE_RUNS selects the artifact directory. For an Odoo 19 environment, configure ODOO_URL (HTTPS), ODOO_DB and ODOO_API_KEY in the process environment and pass --inventory odoo. This requires external API access, inventory fields and permission to read costs. Exact internal references such as AL-300x100x10 must be unique. The adapter uses free_qty and standard_price for a USD company with unit quantities. Standard cost is an estimate, distinct from a live supplier quote. No procurement write operations are exposed.

[Odoo JSON-2 API](https://www.odoo.com/documentation/19.0/developer/reference/external_api.html) · [FreeCAD](https://github.com/FreeCAD/FreeCAD) · [build123d](https://github.com/build123d/build123d) · [StrictDoc](https://github.com/strictdoc-project/strictdoc)
