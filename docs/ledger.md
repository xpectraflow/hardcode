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
