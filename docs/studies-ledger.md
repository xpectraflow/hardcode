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
