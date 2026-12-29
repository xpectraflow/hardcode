# Hardcode

Local mechanical engineering controllers with a CLI and an MCP server. [Architecture and expansion plan](ARCHITECTURE.md)

## Start with an engineering project

Run `node src/studio.ts` after setup. Open http://127.0.0.1:4173 to choose an editable example or describe your own project. [Twenty engineering projects](docs/engineer-projects.md) includes the evaluation prompt, references, expected deliverables and the limits of the tests. Reproduce the first interview checks with `node scripts/evaluate-projects.mjs`.

Open **Studies** in Studio for [19 editable component studies](docs/engineering-studies.md) with model assumptions, local calculations and downloadable evidence. Run `node scripts/evaluate-studies.mjs` to reproduce the engineering evaluations. M4 remains available through the shelf workflow.

## Try the v0 study on Windows

The supported demonstration is a synthetic imaging payload and separate mechanical benchmarks. It stops at engineering study. The [verification ledger](docs/ledger.md) and [task board](docs/v0-tasks.json) describe the current limits. Complete the dependency and FreeCAD setup below first.

Run `node src/studio.ts` and open http://127.0.0.1:4173 to start a brief, inspect questions and confirm a revision. Studio also reviews shelf runs, including earlier failures, STL previews and exact evidence. The imaging mission and shelf controllers launch from the CLI. Keep `HARDCODE_RUNS` consistent across processes. The default is the local `runs` directory.

For a first interview in PowerShell, try

```powershell
$brief = node src/intake.ts new "20 kg payload, two hours endurance, 50 km range" | ConvertFrom-Json
node src/mission.ts assess $brief.id
node src/intake.ts show $brief.id
```

Use `node src/intake.ts answer ID FIELD "VALUE" --expected DIGEST` to answer each question. Review the updated cards before using `node src/intake.ts confirm ID DIGEST`. This brief leaves the vehicle, purpose, payload definition, route basis and site open. An interview can be completed even when the current engineering adapters cannot evaluate that mission.

To exercise the supported test case separately, inspect the fixture and its assumptions first.

```powershell
$demo = node src/mission.ts fixture | ConvertFrom-Json
node src/intake.ts show $demo.id
```

If those synthetic assumptions are appropriate for the test, run

```powershell
node src/intake.ts confirm $demo.id $demo.digest
$study = node src/mission.ts run $demo.id $demo.digest replay | ConvertFrom-Json
node src/mission.ts inspect $study.folder
.venv\Scripts\python.exe -S hardcode/verify_release.py $study.zip --extract "$($study.folder)\unpacked"
```

The replay uses recorded proposals and executes real local workers. Replace `replay` with `live` to use an authenticated Codex CLI for the shelf planner. Stock, component offers and mission power curves stay synthetic in both modes. No purchasing or RFQ submission occurs. Read `study/summary.json` for unresolved items, `study/trials` for rejected proposals and `trace-matrix.json` for the final shelf criteria. The mount CAD, beam coupon and shelf are separate experiments.

A changed confirmation makes the old study stale. After editing only delivery city, PIN or assembly city and confirming the new digest, use `node src/mission.ts refresh OLD_FOLDER NEW_DIGEST`. The resulting study retains the earlier model history and reuses unchanged geometry and simulation evidence. The fixture supports Bengaluru 560001 and Delhi 110001. Inspect returns exit 2 for stale evidence. A failed study keeps its partial folder. Start a fresh run after correcting the issue. Full study resumption is still open.

Run `node scripts/reproduce.mjs checks` for both CAD baselines, type checking, lint, Node tests and pytest with FreeCAD enabled. Run `node scripts/reproduce.mjs replay` for one offline trial or `node scripts/reproduce.mjs live` for three live planner trials. Each command prints a new evidence directory under `.tools`. The runner records exits, verifies each ZIP with Python's standard library, regenerates the final shelf from the exported specification and catalog, and compares the result with an independent calculation.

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
