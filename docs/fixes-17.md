# Verification of the 17 findings from the Hardcode review

The review covered `82f1cea`. The integrated code was tested on Windows Arush at `4bfe11e81faf8a848dd95e2b6f03b3c240e12db9` in a new local clone. The table follows the original finding numbers. Each targeted command below exited 0 after the repair.

| # | Commits | Result | Observation |
|---|---|---|---|
| 1 | 5e2e510 | Pass | Copied approval, changed revision and changed state digest become stale. The original approval still verifies. |
| 2 | 9b902f1 | Pass | A verified URL returned HTTP 200 before the analysis changed and 409 afterwards. |
| 3 | 485ffed, 9e06197 | Pass | Duplicate load and sensor keys are rejected, including an escaped spelling. The FreeCAD package import repair passed five assembly tests. |
| 4 | 9532e1d | Pass | Changing any of the four budget or sourcing inputs blocks export. Restoring them allows export. |
| 5 | ac2cdc7 | Pass | Changing a catalog price mid-session left the receipt at $21. A new replay rejected the $24 catalog. |
| 6 | 7dcf47e, 4bfe11e | Pass | Mount, tooling and electronics limits do not constrain payload. Unassigned weight prompts a question. Conflicting cargo limits stay disputed. |
| 7 | b9cef35 | Pass | Resubmitting 3 kg preserves reference, date, uncertainty and digest. A change to 4 kg drops the old measurement metadata. |
| 8 | 08da0d6 | Pass | Empty and truncated neighbors remain visible as unreadable. Healthy runs still load. |
| 9 | 9917142 | Pass | Changing a bore radius, either center coordinate or outline position and refreshing the hash blocked RFQ creation. |
| 10 | f67af2e | Pass | The 1.7–3 kg curve yielded 1.815294 kg and 43.835295 Wh. Disjoint curves and an undersized pack failed. |
| 11 | 4303456 | Pass | An explicit bracket request selected mount. A trip mentioning a bracket retained mission questions. |
| 12 | ce40a96 | Pass | An explicit thermal selection survived reload and submission. A subsequent draft started without the selection. |
| 13 | 5d9e960 | Pass | M4 selected 6 mm for either input order at 20 N and moved to 10 mm at 50 N. Input order still governs the default. |
| 14 | bd99a33 | Pass | The jig accepted 0.1 + 0.2 mm at a 0.3 mm limit and rejected added play. |
| 15 | 05e2aca | Pass | The tracker plot holds five intervals over ten hours and returns to center. Retry and stale evidence checks passed. |
| 16 | ace7d77 | Pass | Removing every M5 datum reported three missing. Adding base back and resubmitting left two missing. |
| 17 | f88578f | Pass | Studio resubmitted 1e-7 m without changing the digest. Overflow, underflow and malformed exponents failed. |

## Reproduction

Use the Windows setup in the README. This run used Node 22.23.4, Python 3.12.10, uv 0.14.0, FreeCAD 26.3.0 and build123d 0.10.0. Windows blocked the default virtual environment launcher. The signed Python.org launcher worked. Offline npm installation lacked a dependency, so the checkout used `npm.cmd ci --no-audit --no-fund`.

```powershell
$env:TEST_FREECAD = "1"
$env:PYTHONIOENCODING = "utf8"
$env:HARDCODE_PYTHON = (Resolve-Path .venv/Scripts/python.exe).Path
$env:ASSEMBLY_PYTHON = $env:HARDCODE_PYTHON
$env:ORACLE_PYTHON = $env:HARDCODE_PYTHON
npm.cmd run check
.venv/Scripts/python.exe -m ruff check
.venv/Scripts/python.exe scripts/baseline.py
$env:HARDCODE_RUNS = (Resolve-Path .tools/baseline/runs).Path
$env:HARDCODE_SAMPLE_RUN = Join-Path $env:HARDCODE_RUNS (Get-Content -Raw .tools/baseline/freecad.out | ConvertFrom-Json).id
$env:ORACLE_SHELF_RUN = $env:HARDCODE_SAMPLE_RUN
$tests = Get-ChildItem tests -Filter "*.test.mjs" | Sort-Object Name | Select-Object -ExpandProperty FullName
node --test --test-concurrency=3 src/workflow.test.ts @tests
.venv/Scripts/python.exe -m pytest -q
node scripts/reproduce.mjs replay
node scripts/evaluate-projects.mjs
```

Run individual checks using the same environment. Limit `STUDY_CASES` to S1 only for the indicated command.

```powershell
# 1
node --test src/workflow.test.ts tests/studio.test.mjs
# 2
node --test tests/studio.test.mjs
# 3
.venv/Scripts/python.exe -m pytest tests/test_workflow.py -k duplicate -q
node --test tests/assembly.test.mjs
# 4
node --test tests/mission.test.mjs
# 5
node --test tests/agent.test.mjs
# 6
node --test --test-name-pattern="payload thresholds|unassigned equipment|contradictory cargo" tests/intake.test.mjs tests/redteam.test.mjs
# 7
npm.cmd run check
node --test --test-name-pattern="measurement provenance" tests/intake.test.mjs
# 8
node --check studio/app.js
node --test tests/studio.test.mjs
# 9
node --test tests/factory.test.mjs
# 10
node --test tests/trade.test.mjs
# 11
node --test tests/projects.test.mjs
node scripts/evaluate-projects.mjs
# 12
node --test tests/studio-edits.test.mjs
# 13
npm.cmd run check
node --test tests/m4.test.mjs
# 14
node --test --test-name-pattern="M1 reviewer" tests/study-review.test.mjs
# 15
$env:STUDY_CASES="S1"
node --test tests/studies.test.mjs
Remove-Item Env:STUDY_CASES
# 16
node --test tests/studio-edits.test.mjs
# 17
node --test tests/studio-edits.test.mjs
```

## Integrated results and local evidence

The original before and after logs are under `D:/Projects/Hardcode/.tools/fixes17` as `N-before.log` and `N-pass.log`. See also `3b-pass.log` for FreeCAD and `6b-pass.log` for the additional ambiguous-weight checks. The early package reproducer printed a successful verification on contradictory inputs. The regression now expects a failed export for those mutations.

The following paths are relative to `D:/Projects/.tools/hc-4bfe11e/.tools`. These local artifacts are excluded from Git.

- TypeScript, Prettier, Ruff, both CAD baselines, Node, pytest, replay and project evaluation all exited 0. `fixes17/node.log` records 168 passes, zero failures and zero skips. `fixes17/pytest.log` records 11 passes.
- `fixes17/baseline.log` records the FreeCAD and build123d shelf runs. Each reached review at revision 4. Swapping STEP files made strict inspection exit 2 and review exit 1. Restoring the file returned strict inspection to exit 0.
- `projects-QhRSmv/report.json` records 20 of 20 passing interview evaluations. The incomplete 20 kg, two-hour, 50 km brief stayed blocked. Hardcode asked about the objective, payload type and included equipment.
- `fixes17/mcp.log` records two MCP design calls with FreeCAD. CLI, Studio and the exporter agreed on the copied decision. The approved control exported and verified 19 entries. Strict inspection of the copy exited 2 and export exited 1.
- `verification-1798560264802/ledger.jsonl` records the offline replay, independent verification of 113 entries and rebuild. The archive is `verification-1798560264802/runs/studies/31f130a8-a9de-421e-b055-e6c349b9bf59/study.zip`. Its SHA-256 is `fe7a0a5526c05621898983d5e012a31e1a625d78871c2c5414bda9d1d16a1542`.
- In the extracted `unpacked0/trace-matrix.json`, SHELF-DEFLECTION maps a 2 mm limit to `shelf/spec.json`, `shelf/rev-1/plate.json`, `plate.step` and `analysis.json` in the same revision. The 300 × 100 × 10 mm shelf under 50 N gave 0.782609 mm. The independent calculation agreed. The archived STEP SHA-256 is `1f5c275ec42946d4a05f145deea2181dfc3064d86f7554e26b94ed26c68d02ae`.
- `fixes17/mutations.log` records a separate archive verification test. Four ZIP copies with altered source inputs and refreshed manifest hashes each failed verification with exit 1. The original passed before and after with exit 0.

## Compatibility and limits

Regenerate runs and review them again if a legacy decision lacks its run or state binding. Regenerate older mission archives missing receipt input hashes. Preserve original records for audit.

Use `node src/main.ts run examples/shelf.json --lightest` for M4. Ranking covers the listed thicknesses at fixed material, width and length. Intake suggestions still need confirmation. Studio interaction tests use a scripted DOM and local HTTP. CAD ran locally. Planning used replay, inventory and suppliers used fixtures, and no purchase or RFQ was sent. The archive verifier checks consistency. Physical validation and manufacturing approval remain outside this study.
