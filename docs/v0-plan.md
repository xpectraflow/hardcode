# Hardcode v0 implementation plan

## What the demo must prove

A person describes a mission in ordinary language. Hardcode interviews them, confirms the interpretation, compares architectures, builds and checks candidate assemblies, sources components, revises failed designs and prepares a prototype review package. The person supplies intent and decisions. Coding agents own implementation, test generation, debugging, integration and documentation.

The 48-hour target is a working vertical slice. A validated production system for arbitrary machines is a longer program. Keep intake general. Start detailed design with one reference family, a battery-electric civil imaging multirotor assembled from purchased subsystems and a custom frame and payload mount. This is a proposed software test fixture only. Never assign it to the user's mission by default. A confirmed mission outside the supported family gets a trade study, coverage gaps and a proposed next adapter. Do not force it into the available template.

Use two demonstrations. The original 20 kg brief tests ambiguity and feasibility, with no predetermined winner. A second, explicitly synthetic supported fixture tests the positive path. Calibrate the latter against a documented reference assembly with known dimensions and measured performance before treating its results as meaningful. Freeze the fixture and tolerances before running the design agent. If calibration is unavailable, show a plumbing demo and mark validation blocked.

## 1. The first product screen is an engineering interview

Start with the raw text and editable requirement cards. Ask one to three linked questions at a time. Explain what the answer changes. Offer "I don't know", ranges and comparisons. Preserve the user's words, attachments, answer history and corrections. Do not ask the same question twice unless an answer conflicts or changes.

Example opening for "20 kg payload, 2 hours, 50 km"

> What are you trying to do with the payload? For example, deliver cargo, inspect one location, or map a route. Is the platform already chosen, or should I compare options?
>
> Does 20 kg include the mount, enclosure and payload power supply? Should it carry that load for the full two hours and cover 50 km on the same trip?

Then branch using the answers. These are possible prompts, not a questionnaire to dump into chat.

| Trigger | Ask next | Decision affected |
| --- | --- | --- |
| Imaging | What must the image show? Must the camera stay over a point, track a moving subject, or scan a corridor? Which sensor, lens, field of view, exposure, data rate and power? | Platform eligibility, ground coverage, storage and payload interfaces |
| Stability | Is the priority image sharpness, pointing accuracy, position hold, vibration isolation or load motion? What error and duration are acceptable, in what wind? | Translate "stable" into measurable requirements. Offer side-by-side trade-offs if the user lacks a number |
| Cargo | Dimensions, center of mass range, fragility, loading method, orientation, shift during travel and unloading conditions? | Envelope, attachment and load cases |
| Range and time | Radius, one-way distance or total route? Return with cargo? How much transit, stationary work, reserve and turnaround? Concurrent targets or separate tests? | A single 50 km trip over 2 h averages 25 km/h including stops. A 50 km radius with return is a different mission |
| Operating site | Where does it start, work and finish? Site elevation above mean sea level, operating height above ground, terrain variation, indoor or outdoor, temperature, wind and weather envelope? | Atmospheric inputs, mission phases, environmental limits and applicability. Never equate site elevation and operating height |
| Constraints | Can it use a runway, launch area, road or charging point? What are the hard limits on size, noise, transport, redundancy, and which preferences can trade? | Eliminate incompatible concepts. For sustained stationary imaging screen out conventional fixed-wing-only flight. Keep it eligible for forward mapping |
| Sourcing | Where should parts ship, where will assembly happen, and where may vendors be located? Ask city and PIN, lot size, delivery deadline, import rules, preferred processes and available equipment | Delhi operation, Bengaluru assembly and a third delivery location are separate inputs. Never infer local stock from a vendor address |

The next-question policy ranks unresolved blockers by consequences for architecture, verification, safety, procurement and rework. An LLM proposes questions and interpretations. Code checks field dependencies, units, duplicate answers and contradictions. Keep each field's value or range, unit, source span, status, priority, uncertainty, revision and dependent checks. Distinguish user-confirmed, derived, proposed, disputed and unknown. A geocoded value or sourced weather estimate must show its source, date and uncertainty. Do not silently turn typical weather into a design limit.

Show a living brief containing hard requirements, preferences, exclusions, scenarios, unresolved items and proposed assumptions. Each requirement has a verification method and pass criterion. Give three actions, **Confirm this brief**, **Edit**, and **Explore alternatives only**. Store the confirmation against the exact brief digest. Unresolved blockers permit conditional comparisons only. A background job can keep collecting evidence while waiting. It cannot confirm on the user's behalf.

A later correction makes the affected decisions stale. Show a change preview and seek confirmation for the amended brief. Changing only a ship-to PIN refreshes offers, freight, lead time and vendor eligibility. Preserve identical CAD and solver results. If the new vendor requires another material or motor, propagate that change through geometry, mass, performance and test evidence. Changing operating altitude refreshes environmental inputs and affected mission checks, even when the address for delivery stays fixed.

## 2. Two separate systems of agents

### Coding agents building Hardcode

Use [v0-tasks.json](v0-tasks.json) as the dependency graph. It is a specification for execution, with no scheduler running yet. Target windows are elapsed hours and may overlap. Dependencies outrank the clock. Begin interface sketches and fixture preparation early, but integrate only after dependencies pass.

An integration agent owns shared schemas, the dependency lockfiles, task assignments, integration branch and release report. Give each implementer one isolated checkout, one task, a file ownership boundary, failing test, accepted inputs, required artifacts and exact commands. Keep model context small by linking source files and test outputs instead of pasting chat history. Run independent branches concurrently only when contracts are stable. Serialize FreeCAD jobs initially on Arush. Measure disk contention before adding workers.

For each task, read current HEAD, contracts, failing examples and the last checkpoint. Reproduce the failure, implement the smallest complete behavior, run focused tests, then request independent evaluation. A reviewer gets the original spec, raw evidence and diff, and tries to falsify the result. The author cannot clear their own failed check by editing expected results. Record any intentional specification change separately. Merge green increments, commit and push to Hardcode. Rerun affected integration checks after each merge.

Persist task ID, base SHA, branch, owner, status, attempt, blocker, exact verification commands, exit codes, evidence paths, resulting SHA and next action. Resume from this record after a restart. If two repairs fail for the same reason, switch to a diagnostic task with a minimal reproduction. Spend additional model calls on independent alternatives, counterexamples, source reconciliation and fresh-state reruns. Agreement between models is insufficient evidence.

This approach draws on [OpenAI's Codex engineering report](https://openai.com/index/harness-engineering/) for repository knowledge and feedback loops, [Anthropic's long-running agent experiments](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) for incremental tests and durable progress, and [parallelization and evaluator workflows](https://www.anthropic.com/engineering/building-effective-agents) for separable work and independent critique. These reports inform the workflow. They do not establish a two-day hardware delivery guarantee.

### Engineering agents running inside Hardcode

TypeScript owns the state machine, model calls, permission checks, tool schemas, retries and revision history. Python owns geometry, physics, data extraction and numeric checks. Extend the existing CLI and MCP operations. Keep the shelf example intact. Use local SQLite and the run directory on D for v0. Avoid adding a distributed service before crash recovery works locally.

| Role | Returns | On failure |
| --- | --- | --- |
| Systems interviewer | Confirmed requirements, mission scenarios and trace matrix | Ask the highest-impact unanswered question |
| Architect | Ranked feasible concepts, rejected concepts and limiting assumptions | Ask for a genuine trade decision if no feasible concept remains |
| Sourcing specialist | Evidence-backed component alternatives and region-specific offers | Return an interface or availability conflict to architecture |
| Mechanical designer | Parametric assembly, part IDs, interfaces, material and mass properties | Return a clash or missing dimension to the responsible specialist |
| Simulation specialist | Cases, input decks, raw output, convergence and applicability | Distinguish solver failure from a design failure |
| Manufacturing specialist | Process checks, tolerances, shop capability evidence and draft RFQs | Propose a revised part, process or supplier |
| Independent verifier | Per-requirement verdicts and counterexamples | Open a finding against an exact revision |
| Release coordinator | Reproducible review bundle and unresolved risks | Block unsupported claims and preserve prior evidence |

A job carries project, brief revision, candidate, task ID, role, input references and hashes, allowed tools, expected result schema, lease and idempotency key. A result carries actual tool version, inputs, outputs, units, logs, checksums, uncertainty and findings. The coordinator validates and publishes atomically. A stale result remains historical. Keep supplier documents as untrusted data. Expose allowlisted tools only, isolate generated code, redact credentials, and prohibit outbound RFQs, orders and uploads without separate authorization.

## 3. The engineering loop

1. **Establish scenarios.** Convert the confirmed brief into mission phases, load cases, environment envelopes and testable requirements. Keep preferences separate. Ask before relaxing a hard constraint.
2. **Screen before CAD.** Compare plausible platform families against the mission. Establish conservative bounds. Rank only feasible options by confirmed priorities and robustness. If data is too weak, report unknown. If all explored options fail, report the limiting factors and the explored search space. Do not claim universal impossibility from a finite search.
3. **Source and close budgets.** For the reference family include payload, structure, mounts, propulsion, energy storage, power conversion, controls, sensors, wiring, fasteners and explicit allowances. Select actual part IDs with voltage, current, thermal, mechanical, power and data interfaces. Link datasheet page, units, revision and operating conditions. Iterate total mass, phase performance, usable energy, reserves and center of mass until residuals meet predefined tolerances. Detect oscillation and nonconvergence. Never extrapolate a component curve outside its documented envelope without flagging the result.
4. **Model the assembly.** Generate editable FreeCAD geometry, neutral STEP, lightweight previews and drawings for made parts. Preserve coordinate frames, assembly constraints, mounting holes, envelopes, keep-outs, cable access and service clearances. Label simplified purchased-part geometry. Reopen exports and verify dimensions, solids, mass reconciliation, interference and assembly-to-BOM correspondence. Include electrical block diagram, connection list and interface limits. Custom electronics, flight software and closed-loop flight qualification are outside this first template.
5. **Check the design.** Integrate mission demand by phase against sourced component data. Evaluate loaded and unloaded cases, temperature, altitude, wind, reserves, peak limits and sensitivity to uncertainty. Compare model predictions with an independent bound and a measured reference where available. For the custom mount use a real mesh and structural solver, material evidence, declared support and load assumptions, mesh refinement and a hand-checkable benchmark. For imaging, track pointing and vibration requirements separately. A static stress result cannot establish image stability. Require appropriate dynamic evidence or mark that check unresolved.
6. **Evaluate fabrication and sourcing.** Separate manufacturer part identity, catalog data, distributor offer and manufacturer capability. Store URL, retrieval time, currency, quantity break, stock timestamp, shipping destination, freight, taxes, lead time and confidence. Compare Delhi and Bengaluru using identical part requirements and different delivery profiles. Unknown delivery or price stays unknown. For each made part check stock size, material, process, tool access, tolerances, finish, inspection and quantity against published capabilities. Label shortlist, vendor-confirmed capability and quoted offer separately. Produce an unsent RFQ when evidence is missing.
7. **Repair with evidence.** Each finding identifies the failed requirement, measured value, limit, source and variables allowed to change. Generate alternatives, recompute only dependent jobs, and compare the new candidate against its parent. Freeze a passing candidate before packaging. Suppress duplicate designs using normalized inputs. Stop on verified completion, missing evidence, repeated candidates, exhausted search or an actual user decision. Never convert elapsed time or a retry cap into a pass.

## 4. Delivery sequence and gates

| Hours | Parallel work and integration checkpoint |
| --- | --- |
| 0-4 | Baseline, contracts, two benchmark briefs, negative examples, reference data search. Probe model credentials, solver availability, CAD startup and sources immediately |
| 4-12 | Interview UI and state, durable scheduler, model adapter, component importer, independent oracle and benchmark fixtures. Demonstrate a stopped and resumed clarification |
| 12-22 | Architecture budgets, CAD assembly, mission analysis, structural solver, sourcing and manufacturing checks. Demonstrate one real component through each interface |
| 22-30 | Integrate one live run. Inject an unavailable part and a failed engineering check. Show targeted rework and preserved history |
| 30-38 | Package, evidence viewer, regional variants, vendor shortlist, fresh extraction and replay. Try conflicting user edits and stale evidence |
| 38-48 | Freeze features. Run unseen briefs and independent reproduction, fix regressions and publish a scored result with blockers. If behind, cut extra templates, visual polish and integrations first |

At hour 4, publish a dependency report. Missing model access permits replay development only. Missing suppliers permit fixture tests only. Missing physics tools permit preliminary bounds only. Do not hide unavailable integrations behind simulated success. At hour 24 prioritize one complete supported path over adding more specialists. At hour 48 report the highest gate actually passed.

## 5. Acceptance and final output

Use pass, fail, unknown and stale for individual checks. A requirement passes only when all required scenarios have current evidence, the method applies and uncertainty leaves a passing margin. Each check has a predeclared tolerance and source. Show confidence and limitations alongside numbers.

| Test | Required behavior |
| --- | --- |
| Original brief only | No invented vehicle or operating region. Ask mission and payload questions, then confirm |
| Imaging changes from mapping to stationary inspection | Reopen platform decision, stability criteria and downstream work |
| Same site, Delhi versus Bengaluru delivery | Refresh procurement. Reuse unchanged CAD and analysis. Show missing shipping evidence |
| Same delivery, changed altitude datum | Re-evaluate atmosphere and affected performance. Preserve unrelated offers |
| Substituted heavier component | Recheck interfaces, CAD, mass, center of mass, loads and mission feasibility |
| Impossible budget or missing measured curve | Return failed or unknown with evidence. No fake part or silent requirement relaxation |
| Worker crash, duplicate reply, modified STEP | Recover once, reject stale work, invalidate dependent checks and prior decision |
| Independent replay | Rebuild from pinned inputs. Compare engineering quantities and topology within frozen tolerances, allowing file timestamp differences |

The review package contains the raw and confirmed brief, questions and decisions, trade study, rejected revisions, native assembly, STEP and previews, drawings, make/buy BOM, interfaces, wiring, mass and energy budgets, source records, solver inputs and outputs, convergence report, trace matrix, manufacturing plan, vendor evidence, RFQ drafts, assembly instructions, inspection and physical test plan, risk register, hashes, tool versions and replay command. List missing items explicitly.

**Study complete** means the system can explain the result, including infeasibility. **Ready for prototype review** requires a complete supported design, reproducible checks, manufacturing evidence and explicit remaining physical tests. **Production release** stays unavailable in v0. Physical trials, supplier confirmation, applicable approvals and accountable engineering sign-off cannot be generated by spending more tokens. The long-running system should later ingest measured results, compare them with predictions and reopen affected requirements.

The first demo succeeds only if both the refusal to overclaim and the supported positive path are demonstrated. A polished ZIP alone cannot pass.
