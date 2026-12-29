# Hardcode integration ledger

[Task board](v0-tasks.json) lists owners, scopes, prerequisites, verification commands and gates. Commands for pending items are targets. Only the integration owner changes shared contracts and merges code. Experiments are isolated until dependencies are green.

## T01 baseline and T02 wire contract

Windows D:\Projects\Hardcode, ab98376b5c9cb2ab4cd0c8eadd153b340335ba01. [Original commands, first-run durations, exits and output](evidence/T01/baseline.log). Local raw evidence under .tools/baseline/runs. Both real CAD tools reached awaiting_review with synthetic stock and a linear beam calculation. Four old reviews reopened and one previous failure stayed failed. SHA-256 snapshots of 144 existing files agreed. No OS cache flush.

Independent Sol reviewer swapped a 4 mm STEP into revision 4 of copied c992887ac4244092bb66d8cda1e1ec3f. Inspect reported stale but exited 0. Review exited 1. Added inspect --strict and regression checks for the swap, refused approval and recovery. Rerun pending.

T02 sample is synthetic and checks schema interchange only. Initial CLI mutation suite passed. Independent review pending. First command for reproduction is node --test tests/contracts.test.mjs.

Research needed on primary parts, vendor capabilities and calibration. Model CLI reports authenticated, no live trial counted. No external solver verified. Outstanding work and evals are listed per task.

## T01 passed at 5f7eda02d9c6e9268b90b48835d830d3c8c6bb47

.venv\Scripts\python.exe scripts/baseline.py exited 0. See [retry log](evidence/T01/retry.log). Both live CAD providers and the local solver ran against a synthetic catalog. Swapping the STEP returned strict exit 2 and approval exit 1. Restoration returned 0 on both runs. All previous files unchanged. T02 node --test tests/contracts.test.mjs, npm run check and .venv\Scripts\python.exe -m ruff check exited 0. Await independent audit. T03, T04, T05, T06 and T09 have isolated implementations in progress, gated on T02. Next command is node src/main.ts validate examples/contracts/sample.json.

## T02 passed at 334c9a94208d1bd608a75cd771fe5bdfd552ab15

Independent Sol audit at 5f7eda0 found an invisible source was accepted. node src/main.ts validate .tools/audit02/invisible-source.json now returns 1. Repro included in tests/contracts.test.mjs. node --test tests/contracts.test.mjs and npm run check exited 0. Fixture examples/contracts/sample.json transits TS and Python. Provenance presence does not establish source authenticity. T03 to T06 and T09 unblocked. Run node --test tests/jobs.test.mjs on runtime handoff.

## T03 and T07 review in progress

Runtime 34a3449 integrated fa91ee22aa53f12880860f292dc879c7b0af949d. node --test tests/jobs.test.mjs passed 3 tests including killed publisher, duplicate finish and stale evidence. npm run check exited 1 for formatting. Pending audit and rerun.

Pilot 5b577c9ec445e1121d98361b2af5285b3feb03e9. node src/agent.ts live examples/shelf.json exited 0. Session runs/sessions/218ec5f1-bdc9-445a-9355-fb3d622d59cf/summary.json used authenticated Codex, real FreeCAD, SciPy and fixture stock. Proposals 4, 8 and 10 mm encountered deflection and stock failures before review. node --test tests/agent.test.mjs exited 0 for separate recorded replay and invalid tools. Next run node --test tests/jobs.test.mjs. No agent acceptance until audit and integration.

## Integrated tests at cabd467d46634855ab881a9a1485da0729c54c85

Handoffs T04 3d8f849, T05 316ed26, T06 5a74399, T09 932a061, T10 939dbc9. Run node --test tests/contracts.test.mjs tests/jobs.test.mjs tests/intake.test.mjs tests/sourcing.test.mjs tests/oracle.test.mjs tests/agent.test.mjs tests/trade.test.mjs tests/assembly.test.mjs tests/physics.test.mjs. Exit 0, 71 passes in .tools/cabd467.log. npm run check exited 0 after fixing formatting. Repros use .venv/Scripts/python.exe on Windows.

- T03 reviewer found stale/conflicting completion exits, corrupt status and failed same-byte retry. CLI now exits 2 for noncurrent results, audits on status, quarantines corruption and permits repair. Kill and retry tests passed.
- T04 reviewer confirmed an invalid three-hour dwell in a two-hour mission. Added cross-check and spelled-number handling. Initial interview asks objective, payload kind and mass basis. CLI confirmation now exits 5 for the contradiction and permits conditional status after correction. Rule-based intake cannot resolve arbitrary narrative contradictions.
- T06 reviewer split a STEP edge with coincident coordinates and renewed hashes. python -m hardcode.oracle shelf .tools/audit6810/shelf-split-edge now exits 1. Corrected orientation using FACE_BOUND, including reversed faces. Original shelf control passes.
- T07 changed-spec replay was accepted by the first pilot. node src/agent.ts replay .tools/audit37/shelf-1mm.json examples/agent/recording.json now exits 1. Recording bound to spec and catalog. Live trials remain for integrated commit.
- T08 python -m hardcode.trade .tools/audit6810/trade-over-boundary.json exits 0 with no preferred option after exact rational boundary comparison. Synthetic only.
- T10 python -m hardcode.physics .tools/audit6810/physics-two-supports.json .tools/duplicate-test-2 rejects duplicate keys at input, exit 2. Solver verifies a coupon and prescribed energy only.
- T05 and T09 independent reviewer reproduced synthetic offer relabelling and seating over an empty bore. Fixes in f38d6e0. Next run node --test tests/assembly.test.mjs tests/sourcing.test.mjs. Earlier isolated T09 pytest was interrupted during MCP. Full integrated suite still required.
- T14 2ab9a32 independent package module awaits integration and review. Fixture studies only.

T05 and T09 at f38d6e065077e2d06814cc770c34365416a1fcc1 passed 22 tests including both reviewer mutations, exit 0. npm run check exit 0. Log .tools/f38.log. Next run node --test tests/release.test.mjs.

## First integration review

T11 a2691f9 integrated at 5140c76. T12 5092a86 integrated at 287b3ae. T13 and T14 at 441f51c passed node --test tests/mission.test.mjs tests/release.test.mjs, 7 passes, .tools/441f51c.log. Manual first replay command node src/mission.ts run 2db99950-537c-4c8e-a359-1e0459759f35 b6f251854c6f65b2ca0d8613277d016105723aa284e31e1642dfa5266c55f81b replay exited 0 with runs/studies/cfbf0b3d-c00a-4738-b702-c3b9bfc00818/study.zip. No live offers or real airframe.

Review evidence in .tools/audit11/review.md and .tools/audit1314. Factory shortlisted an inconsistent BOM. Inspection accepted extra analysis. Archive creation accepted missing mount.svg and zero summary energy. First fix ba7c9f275fb2abf89d71240d5ca3aa95df010289. node --test tests/factory.test.mjs tests/studio.test.mjs tests/agent.test.mjs exited 0 with 15 passes and one Studio sample skipped (.tools/initial12.log). Re-run with HARDCODE_RUNS set to baseline runs for real saved-run coverage. Next run node scripts/reproduce.mjs checks.

Studio audit .tools/audit12/repro.mjs demonstrated a wrong list after review and after evidence tampering. node .tools/audit12/rerun.mjs with corrected assertions exited 0, responses in .tools/audit12/replay-pGBD1i. HARDCODE_RUNS set to D:/Projects/Hardcode/runs. node --test tests/studio.test.mjs passed all eight, .tools/studio-fix.log. Prettier repaired src/studio.ts, npm run check and ruff check passed. Studio reviews saved shelf evidence and intake, job dispatch still uses CLI.

T15 3f34005 integrated as d01d68c. Review found exclusions ignored by fixture and lost sourcing impact after reconfirmation. Fixed both and compute deltas from the original confirmed revision. Assembly city now distinct from delivery. T11 is part of the study. T13 and T14 revised to reject extra stale analyses on inspect, missing drawings, contradictory energy totals and mismatched trial histories on export. node --test --test-concurrency=1 tests/mission.test.mjs tests/redteam.test.mjs tests/release.test.mjs passed 15 of 15, exit 0, .tools/gate1315.log. Clean verification preparation at 4926017 in an older checkout exposed retained CRLF on existing files. New clone after attributes change passed types, formatting, lint and two CAD baseline checks. Next run node scripts/reproduce.mjs replay at integrated commit.

## Refresh and independent reproduction

At 4926017dbb37c6d98953ed356d7d4929167567b7 the fresh clone at D:/Projects/.tools/Hardcode-v0-reproduction ran node scripts/reproduce.mjs checks with 96 Node and 10 Python tests passing and no skipped Node tests. Exit 0, .tools/verification-1798520394836/ledger.jsonl. Clone, signed Python 3.12 virtual environment, uv sync --locked --python 3.12 --offline and npm ci --offline --no-audit --no-fund all succeeded.

Precommit runner on dd1d1ea rebuilt the exported STEP from frozen stock. node scripts/reproduce.mjs replay exit 0 in .tools/verification-1798520541338. uvx --offline --python 3.12 --from strictdoc@0.33.1 python -m strictdoc.cli.main export .tools/verification-1798520541338/unpacked0/study/requirements.sdoc --output-dir .tools/sdoc-study exited 0. Early packages predate mandatory sourcing selection in the newer verifier.

At abeebf2a62c389eb6648cc1f9537ac3b28f16540 delivery-only edits preserve identical assembly, simulation and planner history. Assembly location is independently editable. The Delhi gap case initially exited 1 because an RFQ was required, .tools/refresh.log. Fixed to require a draft only on the shortlist path. node --test --test-name-pattern="stale published study" tests/redteam.test.mjs exited 0 (.tools/refresh2.log). Next run node scripts/reproduce.mjs live. Three trials count only fresh model calls and real CAD workers. The rest of the study uses fixtures.

Integrated abeebf2 live and replay evidence in the clean clone under .tools/verification-1798520732726 and .tools/verification-1798520786481. Both node scripts/reproduce.mjs live and node scripts/reproduce.mjs replay exited 0 including four separate extractions, rebuilds and oracle checks. All three live trials have three fresh Codex proposals with FreeCAD. Fixture stock only.

Adversarial beam check at abeebf2 changed 0.7826087 to 0.007 mm and regenerated the input hash. .venv/Scripts/python.exe -S -m hardcode.release .tools/beam-review/shelf .tools/beam-review/incorrect.zip exited 0 while hardcode.oracle shelf rejected the alteration. The revised verifier and exporter both exit 1 on this change. The verifier additionally checks feedback history, solver deck, refined time steps, raw energy and coupon outputs. The first strict comparison incorrectly compared a scalar to the refined time-step list. After correcting it all four original ZIPs verified, exit 0. node --test tests/mission.test.mjs tests/release.test.mjs passed eight, exit 0, .tools/beam-review/retest.log.

## Final independent audit

Pre-fix clean clone at abeebf2a62c389eb6648cc1f9537ac3b28f16540 passed 104 Node tests, 10 Python tests, lint and baseline in .tools/verification-1798520745342, exit 0. The live and replay command records and package hashes are in docs/evidence/T16. Clean replay at 86fd2f9f99f1bf650082cb060e31e2a013983adc also exited 0, .tools/verification-1798521119798.

Sol retested earlier defects and found a new false success at abeebf2. In .tools/audit16/reproduce.ps1 a copy of the mount was substituted for the assembly STEP. Updating local hashes let a refresh publish it despite the original intact ZIP. Evidence in .tools/audit16/comparisons-pinned.json. Inspection now compares the publication index and local tree against a verified temporary extraction. Refresh reads exclusively from that extraction. The package verifier separately rejects duplicate assembly and part STEP. Retest with HARDCODE_RUNS=.tools/audit16/runs and the folder from .tools/audit16/baseline.json. node src/mission.ts inspect FOLDER exits 2 naming assembly/assembly.step and assembly/report.json. node src/mission.ts refresh FOLDER DIGEST exits 1. python -S hardcode/verify_release.py rejects the previously accepted refresh with exit 1, intact original exits 0.

## Integrated verification at 9002caac586e76ed97fac4c0c24e61929ff495df

Clean checkout D:/Projects/.tools/Hardcode-v0-reproduction. git fetch origin main, git checkout --detach FETCH_HEAD and uv sync --locked --python 3.12 --offline exited 0. No tracked edits. Upstream for the verification clone is D:/Projects/Hardcode. The root checkout pushed the same SHA to xpectraflow/hardcode main.

- node scripts/reproduce.mjs live exited 0. See .tools/verification-1798521262142/ledger.jsonl. Three genuine planner trials, each with deflection failure, then fixture stock rejection, then accepted numerical checks awaiting review. All ZIPs extracted, independently verified and rebuilt. No RFQ or order sent.
- node scripts/reproduce.mjs replay exited 0 in .tools/verification-1798521265697. One recorded sequence with real local worker execution. The .tools/verified-refresh.log in the root checkout captures the two targeted precommit refresh and mission regressions. After commit the pinned mutation in .tools/audit16 again exited 2 on inspect and 1 on refresh, and the beam and duplicate-part packages both failed verification with exit 1.
- node D:/Projects/Hardcode/docs/evidence/T16/interview.mjs and node D:/Projects/Hardcode/docs/evidence/T16/trace.mjs .tools/verification-1798521262142/unpacked1 both exited 0. The first driver initially expected HTTP 422 for incomplete input. The actual HTTP 200 response recorded conditional confirmation and the mission stayed blocked. The second driver initially expected strict inspect exit 0 for an exhausted run. Corrected the expectation to 2 and reran both drivers. Machine-readable evidence in first-user.jsonl and engineer.jsonl.
- In the primary checkout, .venv/Scripts/python.exe -S hardcode/verify_release.py output/9002caa/study.zip --extract output/9002caa/review exited 0, 113 entries. For each of study and shelf, uvx --offline --python 3.12 --from strictdoc@0.33.1 python -m strictdoc.cli.main export output/9002caa/review/NAME/requirements.sdoc --output-dir output/9002caa/requirements-NAME exited 0. HTML and logs are local to output/9002caa.
- First command to reproduce the milestone is node scripts/reproduce.mjs checks. See [the acceptance report](v0-verification.md) for unresolved system engineering work.

Final checks under .tools/verification-1798521251933 exited 0 at 9002caac586e76ed97fac4c0c24e61929ff495df. All 105 Node and 10 Python tests passed. No skips. TEST_FREECAD=1, including MCP. TypeScript, formatting and Ruff passed. The detached checkout stayed clean. The release level is engineering study. See docs/v0-verification.md and docs/evidence/T16 for detailed gates, exits, trial paths and hashes.

## Individual engineering projects

[Twenty briefs and evaluation prompt](engineer-projects.md) with the [baseline](evidence/engineers/before.json) and [clean result](evidence/engineers/after.json). Node scripts/evaluate-projects.mjs returned exit 1 at 7a0486c32c396d59e6808a3ba7681911020a9da9. Only A4 passed. The first-run evaluation script and examples were untracked at the time and frozen in 93b8f51. The initial change at 65f0e10394b41752c53bbb4db686ea4ec4343815 introduced editable project examples, project-specific questions and requirements download. An independent review used a label-peel test bench with an existing fixture. The intake selected the fixture and allowed confirmation without calibration. The corrected version prioritizes the requested deliverable and requires a focus when multiple distinct families match. Changing focus invalidates technical answers. The original reproduction is under .tools/intake-review-65f0e10-519bbe8e and the automated regression is in tests/projects.test.mjs.

Clean verification at fd18f605d31696d2b299024522bc35911a9e0cc5 in D:/Projects/.tools/Hardcode-v0-reproduction on Windows. node scripts/evaluate-projects.mjs exited 0, 20 of 20 first interviews passed. With HARDCODE_RUNS set to the absolute .tools/baseline/runs, node --test tests/projects.test.mjs tests/intake.test.mjs tests/studio.test.mjs tests/redteam.test.mjs tests/mission.test.mjs exited 0 with 31 tests passed, none skipped. npm run check and node --check studio/app.js exited 0. In D:/Projects/Hardcode with HARDCODE_RUNS set to the after.json runs directory, node src/intake.ts export SESSION exited 0 for each saved ID. uvx --offline --python 3.12 --from strictdoc@0.33.1 python -m strictdoc.cli.main export output/engineer-ideas/fd18f60/briefs --output-dir output/engineer-ideas/fd18f60/rendered exited 0 and produced 20 HTML documents.

M4 separate fixture test at 65f0e10. Set HARDCODE_RUNS to the absolute output/engineer-ideas/65f0e10/runs directory. Use examples/shelf.json and a second copy with tip_load_n set to 150. For each, node src/main.ts run SPEC --cad freecad --inventory catalog exited 0. node src/main.ts inspect ID --strict exited 0 for adf360ecd96445dd82d3b27d55d6fed2 and 2 for f5ab5d9e9bcf4253b571c1dc3b770983. See docs/evidence/engineers/M4-50-inspect.json and M4-150-inspect.json. For each run, .venv/Scripts/python.exe -S -m hardcode.release RUN_FOLDER ZIP and .venv/Scripts/python.exe -S hardcode/verify_release.py ZIP --extract NEW_FOLDER both exited 0. Each ZIP contains 45 verified entries. Local files are output/engineer-ideas/65f0e10/M4-50.zip and M4-150.zip. This was a manual translation to an existing test case, with synthetic inventory. Other project-specific outputs still require implementation. No live model or physical validation was counted for these twenty briefs.


## Nineteen component studies

[Implementation, handoffs and clean-checkout results](studies-ledger.md) cover the remaining cases from the engineer project set. At b7f31bb the suite exercised all nineteen standalone models, 24 reviewer probes and Studio. The [usage guide](engineering-studies.md) lists physical validation, field data and model extensions still needed for each project.
