# Windows verification at 9002caa

**Highest verified milestone — engineering study.** The original 20 kg, two-hour, 50 km brief is an interview test. The positive case is a separate 0.2 kg, 15 minute, 3 km synthetic study. Its frame, bought-part envelope and payload mount are CAD fixtures. The structural coupon and shelf are independent experiments. No aircraft design is approved.

The integrated checkout was clean at `9002caac586e76ed97fac4c0c24e61929ff495df` under `D:\Projects\.tools\Hardcode-v0-reproduction`. The [task board](v0-tasks.json) contains ownership, dependencies, scopes, commands and acceptance criteria. The [ledger](ledger.md) records fixes and earlier unsuccessful runs. A subsequent documentation commit records this evidence.

## What passed

- [Clean checks](evidence/T16/checks-9002caa.jsonl) include [the shelf baseline](evidence/T16/checks-9002caa-baseline.log), [Node tests](evidence/T16/checks-9002caa-node.log) and [pytest](evidence/T16/checks-9002caa-pytest.log). All 105 Node tests and 10 Python tests passed. No tests were skipped. The baseline used Node 22.23.4, Python 3.12.10, uv 0.14.0, FreeCAD 26.3.0 and build123d 0.10.0.
- [Three live planner trials](evidence/T16/live-9002caa.json) used nine fresh Codex proposals. [Commands and exits](evidence/T16/live-9002caa.jsonl) include extraction with the Python standard library, rebuild with FreeCAD and numerical checks with the independent oracle. Each trial rejected the 4 mm plate for excessive deflection and the 8 mm plate for zero fixture stock. The 10 mm plate reached review. No supplier or inventory service ran live.
- [One offline replay](evidence/T16/replay-9002caa.json) used the recording and the real local workers. [Replay commands](evidence/T16/replay-9002caa.jsonl) are separate from the live trial counts.
- [Studio HTTP interview](evidence/T16/first-user.jsonl) and [driver](evidence/T16/interview.mjs) cover the 20 kg brief, server restart, stale answer rejection, clarification and explicit confirmation. The first confirmation was conditional and blocked design. The later example answers specified stationary imaging, site elevation, operating height, delivery and assembly. The result was unsupported. The selected example answers are test data.
- [Engineer trace](evidence/T16/engineer.jsonl) and [driver](evidence/T16/trace.mjs) follow SHELF-DEFLECTION on trial 3, local revision 1, STEP SHA-256 `3ecdca8e064914878a6f7ef24c791d7047032f98c990f4a34832d2a7a9461f8f`. The inputs in `shelf/spec.json` and `shelf/rev-1/plate.json` specify 300 by 100 by 10 mm and 50 N. The raw result in `shelf/rev-1/analysis.json` is 0.782609 mm against a 2 mm ceiling. The closed-form model uses 69,000 MPa. On a copy, 150 N made the original spec stale, blocked review and produced 2.347826 mm on a new solve. Restoring the original input restored review eligibility.

## Acceptance by task

| Task | Result | Evidence and remaining work |
| --- | --- | --- |
| T01 | Passed | Native and build123d shelf smoke tests, swap, refusal and recovery. Existing-run file hashes matched at baseline. |
| T02 | Passed | Contract round trip and unit, identifier and provenance rejection tests. Use of these schemas by every worker is still pending. |
| T03 | Passed | Job store crash, duplicate, invalidation and retry tests. Whole-study restart currently starts another run. |
| T04 | Passed | Studio and CLI interviews, conditional confirmation, edited digest, imaging branches, altitude and geography. Language coverage is rule-based. |
| T05 | Passed | Curated component records, incompatible and unavailable options, regional fixture offers. Live price, inventory and freight remain blocked. |
| T06 | Passed | Independent budget, topology and shelf checks including altered raw data. |
| T07 | Passed | Three live shelf planner runs, schema-limited tools and separate replay. Additional discipline planners remain open. |
| T08 | Passed | Three synthetic alternatives, substitution, failed convergence and bounds. Measured flight performance and a sourced system budget remain blocked. |
| T09 | Passed | Native reopen, STEP, placements, part exports, drawings, make/buy checks and interference cases for a synthetic payload assembly. |
| T10 | Blocked | Coupon mesh and prescribed-energy tests passed. A representative assembly load case, verified supports, material data and a validated mount model remain missing. |
| T11 | Passed | Machine capacity rejection, Bengaluru shortlist, Delhi gaps and unsent draft. Vendor capability and lead times require confirmation. |
| T12 | Passed | Brief, restart, review history, preview and stale evidence through local Studio. Dispatch and complete study browsing still require CLI or files. |
| T13 | Passed | Live shelf rework from structural and stock failures with retained evidence. A full vehicle loop with actual components remains blocked. |
| T14 | Passed | 113 entries per benchmark package. Missing drawings, duplicate assembly STEP, altered raw results and stale receipts rejected. The trace matrix covers the shelf. ZIP checksums are unsigned. |
| T15 | Passed | Three live trials, replay, changed region, failed edits, unsupported platforms, interrupted intake and independent extraction. |
| T16 | Passed | Fresh clone at the pinned commit reproduced the supported benchmark. See receipts above. |

## What is still blocked

The end-to-end prototype gate remains blocked. Prioritize measured reference data, compatible sourced components and supplier confirmations. Then connect the selected components to the CAD assembly, interfaces and wiring, close mass, center-of-gravity and reserve budgets, and validate structural loads and image stability. A complete assembly procedure, physical test and inspection records, release trace for every requirement and accountable review remain outstanding. No RFQ was sent and no order was placed.

## Reproduction

On Windows, install dependencies as described in the README and set FREECAD_CMD. Run from the pinned checkout.

```powershell
node scripts/reproduce.mjs checks
node scripts/reproduce.mjs replay
node scripts/reproduce.mjs live
```

The last command requires an authenticated Codex CLI. The two verification drivers were added with this evidence. Invoke them from the pinned checkout with their absolute paths in the evidence checkout. For the trace driver pass the extracted first live trial directory as its only argument.

The local delivery directory is `D:\Projects\Hardcode\output\9002caa`. The first live ZIP has SHA-256 `e7ecc85fbd0eaa790ca11e4ae12c5f2010b2df1fdd03edaac7e991787b47f7f9`. The verified extraction is in `review`. StrictDoc HTML for both specifications is beside it. The large binary artifacts stay on D drive. The Git repository contains the scripts, receipts and digests.
