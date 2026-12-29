# Component studies implementation ledger

Baseline d68936c. The 20 intake prompts are the scope. M4 uses the existing shelf workflow. All other IDs have a dedicated task. Astra owns integration, TS orchestration, Python schema and the worker for each task in sequence. Sol reviewers independently try to obtain a wrong success. Inputs are synthetic. A passing eval means the model behaves as specified within the assumptions in result.json. Physical acceptance remains open for every project.

Each ID owns examples/studies/ID.json, hardcode/studies/id.py (lowercase), tests/studies/ID.mjs. Each depends on the shared runner at 75e47cc and locked Python environment. CAD tasks use Open Cascade. For any row, run `$env:STUDY_CASES='ID'` then `node --test tests/studies.test.mjs`. Require expected numerical or artifact evidence, changed output, stale original, invalid input rejection, successful retry, and tamper detection. First command after handoff is `node --test tests/study-review.test.mjs` for adversarial checks.

| Task | Acceptance on amendment | First run / follow-up |
|---|---|---|
| A1 | Recalculate sampled isolator response after mass change | 75e47cc passed. Continuous sweep not covered |
| A2 | Relocated port clears battery and emits shell | 58a79af passed. Reject thin bridges |
| A3 | Narrow change threshold removes sensor | 9ce0710 passed. Account for two readings |
| A4 | Stationary requirement excludes fixed wing alone | 9ce0710 passed. Exact ceiling at overlap boundary |
| A5 | Span increase changes predicted curve and exceeds gauge | 9ce0710 passed. Lock unloaded zero |
| M1 | Datum change moves centers and recalculates edge | dd1792b passed. Reject tangencies |
| M2 | Third cup exceeds travel | dd1792b passed. Reject underflow and excess opening |
| M3 | Shallow drawer requires repack | dd1792b passed. Verify cut volume and closed mesh |
| M5 | Missing shared datum blocks nest | dd1792b passed. Compare decimal travel |

Aerospace and mechanical handoffs. Reviewer reproductions under .tools/auditA and .tools/auditM. Corrected all four aerospace errors and seven mechanical cases. A3 fixture threshold adjusted from 0.04 to 0.05 N to bracket the corrected floor. A1 remains discrete spectral lines only. Local .tools/repairs.log has nine scenario passes and twelve reviewer cases, exit 0. Next groups are automotive then student projects, then Studio and clean reproduction.


| Task | Acceptance on amendment | Verification |
|---|---|---|
| V1 | Board swap changes bezel fit and clearance | Local CLI pass |
| V2 | Swapped nets fail independent pin map | Local CLI pass |
| V3 | Pickup movement changes camber and limit flags | Local CLI pass |
| V4 | Smaller inlet fails air budget | Local CLI pass |
| V5 | Shorter driver needs more stop travel | Local CLI pass |

Automotive handoff after d3f3e1b. Each .tools/ID-study.log exited 0. Next run reviewer counterexamples on the automotive commit.


| Task | Acceptance on amendment | Verification |
|---|---|---|
| S1 | Cloudy bins erase predicted net gain | CLI pass |
| S2 | Width adjustment changes plate volume and preserves travel | First fixture violated edge limit, corrected pitches to 52 and 60 mm. CLI pass |
| S3 | Too thick desk blocks fit trial | CLI pass |
| S4 | Still air triggers test plan and keeps bias unverified | CLI pass |
| S5 | Doubling exposure exhausts angular error budget | CLI pass |

Student handoff after 7f4552d. Each .tools/ID-study.log exited 0. Next review model limits and add Studio access.

Automotive review of 7f4552d. See .tools/auditV. Fixed decimal boundaries at clearance, thermal budget and reach, distinct wiring labels, clipped interference, plotted joint warnings and cockpit advice. Re-ran all automotive and accumulated reviewer cases in .tools/auto-repairs.log, 23 passed, exit 0.

Student review of 0705bdd. See .tools/auditS. Optimized daily motion on a one-degree grid with travel endpoints, measured mesh opening against shank plus allowance, made jaw comparisons decimal, flagged direct radial sun and checked fast clock frequency. The five scenarios and all 24 reviewer probes passed in .tools/student-repairs.log, exit 0.

Studio integration. Astra owns src/studio.ts, studio assets and tests/study-studio.test.mjs. Depends on 1d77301. All 19 examples submitted via the loopback API with their downloads, rejected malformed data, retry, edited bezel and stale download denial. Run node --test tests/study-studio.test.mjs tests/studio.test.mjs. Local .tools/http.log exited 0, shelf check skipped until HARDCODE_RUNS pointed at reproduction .tools/baseline/runs. Then .tools/studio-repeat.log passed all eight existing tests. Browser interaction remains unverified.

Clean c5d4d3a reproduced 44 checks and 38 bundles under output/studies/c5d4d3a6-JucZSv. Studio review of b1737b7 under .tools/auditUI found fixture mislabeling, stale link feedback and leftover invalid jobs. Restrict fixture claims to catalog input, label synthetic edits user-unverified, clean failed staging and clear results after rejected downloads or image errors. The UI script harness with actual local HTTP, all Studio examples and two CLI smoke cases passed in .tools/ui-repeat.log. Next run node scripts/evaluate-studies.mjs from a clean checkout.


## Integrated reproduction on Windows

The implementation at `b7f31bb86b4ffa8ae9091746eb23de369b380e46` includes all changes through the Studio review. Started from a clean detached checkout in D:\Projects\.tools\Hardcode-v0-reproduction with the existing locked environment, Node 22.23.4, Python 3.12.10 and OCP 7.8.1.1. Original worker commits and targeted fixes are listed above. Local evidence root is `D:\Projects\Hardcode\output\studies\b7f31bb8-mr1L1m`. All data in this exercise are synthetic, including the changes tagged user-unverified.

| Criterion | Result | Evidence relative to the evidence root |
|---|---|---|
| Type and format checks | Passed, exit 0 | npm.cmd run check in check.log |
| Python lint | Passed, exit 0 | .venv/Scripts/python.exe -m ruff check in ruff.log |
| Interview and shelf regression | Passed, exit 0 | node --test tests/projects.test.mjs tests/intake.test.mjs tests/studio.test.mjs, 22/22 in related.log with HARDCODE_RUNS pointing at .tools/baseline/runs |
| Incomplete projects blocked | Passed, exit 0 | node scripts/evaluate-projects.mjs in interviews.log. 20/20 relevant, 20/20 guarded, no unrelated flight prompts |
| First-time brief | Passed, intake and assessment exit 0 | brief.json and assessment.json |
| Shell envelope and geometry | Passed, exit 0 | verify-shell.py, shell.log and A2/changed |
| Physical acceptance and live fulfillment | Blocked for all 19 | Needs measured limits and field or bench evidence. No live sourcing, vendor, manufacturing or physical integration counted |
| Human usability | Open | Script test and HTTP exercise only. No browser session or participant study |

### Independent trace

With HARDCODE_RUNS set to the evidence root's brief directory, ran `node src/intake.ts new "I need to carry 20 kg for 2 hours with 50 km range."` then `node src/mission.ts assess` with the ID saved in brief.json. First questions cover purpose, payload type and mass basis. Platform, stability, site, altitude, range interpretation and confirmation remain blockers.

For A2 the radial plug must clear the battery and board. The 44 mm center intersected the battery and did not publish CAD. Moving the center to 68 mm put the lower plug face at 64 mm, leaving 8 mm above the battery top. Run ID 1f101081-5a97-4a47-a4b8-c38a29e6a58a. The A2/changed manifest binds input.json, result.json, section.svg, shell.step and shell.stl. STEP SHA-256 is `99a8f46c9bfc3e718b2ccab1982e2bbde66e3e373c7ac22b004769d187d71cee`.

Ran `.venv/Scripts/python.exe "$out/verify-shell.py"` with $out set to the evidence root. Independent cylinder integration gave 46057.38270628 cubic mm. The reopened STEP agreed within one part per million. Signed triangle integration gave 46041.84531619 cubic mm, within the 0.5 percent mesh tolerance. This is a geometric check. Structural and thermal performance remain outside A2. Running `node src/studies.ts inspect "$out/A2/original" "$out/A2/changed/input.json"` returned stale source, exit 2. Inspecting A2/changed against that source returned current, exit 0.


### Final status by project

`node scripts/evaluate-studies.mjs D:/Projects/Hardcode/output/studies` returned 0. [45 tests passed](evidence/engineers/studies.tap) with zero failures or skips. This includes 19 complete CLI cases, 24 adversarial probes, the all-project HTTP check and a DOM harness for stale results. Each row passed its project-specific assertions and common acceptance checks. [Machine report](evidence/engineers/studies.json) records decisions, artifact paths, exit codes and digest of each exported manifest. All 38 bundles passed independent file and hash checks. The checkout remained clean.

| ID | Study | First decision | Amended decision | Eval |
|---|---|---|---|---|
| A1 | Flight controller isolation mount | candidate | candidate | Passed |
| A2 | CanSat packaging | rework | candidate | Passed |
| A3 | Wind tunnel balance | shortlist | no match | Passed |
| A4 | Field mapping mission | coverage only | coverage only | Passed |
| A5 | Wing spar deflection bench | screened | rework | Passed |
| M1 | Repeat drill jig | candidate | candidate | Passed |
| M2 | Gripper for fragile parts | candidate | rework | Passed |
| M3 | Custom tool trays | candidate | repack | Passed |
| M5 | Quick-change inspection nest | candidate | rework | Passed |
| V1 | Student race car dash | candidate | rework | Passed |
| V2 | Sensor wiring harness | consistent | pin mismatch | Passed |
| V3 | Suspension geometry explorer | joint flags | joint flags | Passed |
| V4 | Radiator duct comparison | compare | compare | Passed |
| V5 | Adjustable cockpit mock-up | candidate | rework | Passed |
| S1 | Solar tracking demonstrator | tracking | fixed | Passed |
| S2 | Line follower sensor carrier | candidate | candidate | Passed |
| S3 | Accessible switch holder | fit trial | rework | Passed |
| S4 | Campus weather station shield | reference test required | still air test required | Passed |
| S5 | Camera star tracker | candidate | rework | Passed |

Each ID folder holds trace.json with exact commands, invalid.json and the original and changed bundles. The common exit sequence is 0 for example, run, inspect, run, inspect, 2 for stale source, 1 for invalid input, 0 for retry and inspect, then 2 for the tampered retry. Same-decision pairs must still change the numerical or categorical evidence. For further testing and research see the [per-project model limits](engineering-studies.md).
