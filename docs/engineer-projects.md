# Twenty projects for individual hardware builders

## Evaluation prompt

> Find 20 jobs an individual aerospace engineer, mechanical engineer, automotive engineer or student would start without a company rollout. Give each group five. Choose tasks that repeatedly cost time through measurement, drawing revisions, sourcing, calculations or rebuilding. Anchor each in a public project or technical example. Write the first request in the builder's voice with information still missing. Specify a useful clarification, an artifact the builder could check, and one change that should invalidate a result. Start with a real user entry point. Record original behavior before changing Hardcode. Reuse the same cases, keep example inputs separate from verified facts, and give interview, engineering and physical validation separate scores. Report unsupported cases and prioritize the next improvements.

These are original test briefs. The links illustrate related work. They establish neither popularity nor demand. Each requested output is an evaluation target. The wording and numerical examples are synthetic. For an actual user study, record time to a first useful artifact, abandoned steps, corrections and repeat use with engineering teams and students.

## Results on Windows

| Check | [Before](evidence/engineers/before.json) | [After](evidence/engineers/after.json) |
| --- | --- | --- |
| First interview passed | 1 of 20 | 20 of 20 |
| Unrelated flight requirements | 19 of 20 | 0 of 20 |
| Incomplete design blocked | 20 of 20 | 20 of 20 |

The before run used the unchanged product at `7a0486c`. The benchmark was committed as `93b8f51` and rerun without changes at `fd18f60`. The [test log](evidence/engineers/regression.log) covers the interview, export, mission, regional and Studio regression tests. The tests use local HTTP and CLI entry points. They do not measure browser interaction time or human satisfaction. All twenty draft requirement documents rendered through StrictDoc 0.33.1. These are incomplete interviews.

## Where to start

Start with M4 for a measurable calculation, A2 for a fit problem that transfers to V1 and M3, and V2 for an output that a second person can check pin by pin. A working feature should save the user a specific iteration. For example, catching an inaccessible port before printing is more useful than a plausible enclosure rendering.

## Aerospace

| Example and reference | What the builder asks | Clarify | Desired output | Change to test |
| --- | --- | --- | --- | --- |
| [A1 Flight controller isolation mount](https://ardupilot.org/copter/docs/common-vibration-damping.html) | Our drone's flight controller logs vibration. Can I change the mount without changing the frame? | Frame pattern and vibration spectrum | Compare two isolators and flag resonance risks | Swap the controller mass |
| [A2 CanSat packaging](https://education.esa.int/what_is_a_cansat/) | I keep reprinting the CanSat enclosure because the USB plug hits the battery. | Board stack and plugged-in cable clearance | Section view, interference list and printable shell | Move the USB port |
| [A3 Wind tunnel balance](https://www.nasa.gov/aeronautics/aeronautics-stem/bga/force-balance-lift/) | Build a wind tunnel balance for our foam wings. I need to tell small lift changes apart. | Force range and calibration reference | Sensor shortlist and calibration worksheet | Halve the minimum detectable change |
| [A4 Field mapping mission](https://ardupilot.org/copter/docs/common-3d-mapping.html) | Map a 3 km corridor with a 650 g camera. I have not picked an aircraft yet. | Coverage, overlap and imaging mode | Compare coverage concepts and list missing flight evidence | Require stationary observation |
| [A5 Wing spar deflection bench](https://mtil.illinois.edu/tests/bend) | I need a bending test rig to compare two model wing spars without moving the gauge each time. | Measurement range and zero reference | Test layout and comparable load versus deflection plots | Change the support span |

## Mechanical engineering

| Example and reference | What the builder asks | Clarify | Desired output | Change to test |
| --- | --- | --- | --- | --- |
| [M1 Repeat drill jig](https://digitalcommons.cwu.edu/undergradproj/50/) | I need a drill jig for 40 brackets. Marking each hole by hand is taking all afternoon. | Locating faces and allowable hole error | Jig drawing and worst-case hole position error | Move the locating edge |
| [M2 Gripper for fragile parts](https://github.com/ggao50/SO101-Parallel-Gripper) | Design a parallel gripper that can pick two sizes of thin cups without crushing either. | Jaw travel and maximum grip force | Opening sweep and force limits across both cup sizes | Add a smaller cup |
| [M3 Custom tool trays](https://github.com/Stu142/FreeCAD-Gridfinity-Workbench) | My calipers and sockets are loose in a drawer. Make a tool tray I can print in sections. | Drawer envelope and finger clearance | Parametric tray layout with print-bed splits | Reduce drawer depth |
| [M4 Cantilever instrument shelf](https://digitalcommons.cwu.edu/undergradproj/122/) | Find the lightest stocked plate for a cantilever shelf on my bench. The indicator cannot move more than 2 mm. | Load position and support geometry | Thickness comparison, CAD and a deflection check | Triple the tip load |
| [M5 Quick-change inspection nest](https://digitalcommons.cwu.edu/undergradproj/50/) | We inspect two versions of a machined housing. I want one locating fixture for both. | Common datums and repeatability target | Two-variant fit report with a shared nest design | Remove a common datum |

## Automotive

| Example and reference | What the builder asks | Clarify | Desired output | Change to test |
| --- | --- | --- | --- | --- |
| [V1 Student race car dash](https://github.com/ezif/Formula-Student-Dashboard) | Package a replacement dashboard display in the existing Formula Student dash enclosure. Keep the connectors accessible. | Display envelope and connector keep-outs | Bezel CAD and connector clearance drawing | Replace the display board |
| [V2 Sensor wiring harness](https://github.com/wireviz/WireViz/) | Our sensor wiring harness spreadsheet is always out of sync. Turn the pin list into something the team can build. | Connector pinout and branch lengths | Pin-to-pin drawing, cut list and continuity checks | Invert two pin assignments |
| [V3 Suspension geometry explorer](https://github.com/ColinSpilker/FSAE-Suspension-Calc) | Compare two double wishbone suspension layouts before we move the pickup points in CAD. | Wheel travel and hard-point coordinates | Camber plot with joint limit warnings | Move one pickup point |
| [V4 Radiator duct comparison](https://repository.library.washu.edu/mems500/98/) | Can we fit a smaller radiator duct in our sidepod without losing too much cooling? | Heat target and airflow conditions | Compare duct sections with pressure and thermal assumptions | Reduce inlet area |
| [V5 Adjustable cockpit mock-up](https://www.imeche.org/news/news-article/formula-student-fundamentals---part-3) | Make a cockpit mock-up for our student car so everyone can check pedal reach before we cut tubes. | Seat reference and repeatable pedal positions | Adjustable buck layout and reach comparison | Add a shorter driver |

## College and maker projects

| Example and reference | What the builder asks | Clarify | Desired output | Change to test |
| --- | --- | --- | --- | --- |
| [S1 Solar tracking demonstrator](https://github.com/H3EsAwY/TrackingTheSun) | For a college demo, build a solar tracker and show whether it beats a fixed panel after motor losses. | Angular travel and motor torque | Motion layout and net daily energy comparison | Include cloudy periods |
| [S2 Line follower sensor carrier](https://github.com/jujhaar2409/line-follower) | Our line follower misses tight bends. I need a sensor mount I can slide back and forth. | Chassis holes and adjustment range | Printable carrier and sensor-position experiment | Change sensor board width |
| [S3 Accessible switch holder](https://www.makersmakingchange.com/product/suctioncup-switch-mount/01tJR00000068zXYAQ) | Make a desk clamp mount for a large accessibility switch. The user needs to reposition it without tools. | Desk interface and user adjustment force | Adjustable mount concept and user fit checklist | Change the desk thickness |
| [S4 Campus weather station shield](https://github.com/3d-paws/3D-PAWS-Print-Files) | Our weather station reads too high in sunlight. Design a radiation shield for the temperature sensor. | Allowable bias and ventilation conditions | Printable shield and shaded-reference comparison plan | Test in still air |
| [S5 Camera star tracker](https://github.com/OG-star-tech/OG-star-tracker-) | I want a star tracker for my camera using the stepper motors in our lab. Long exposures show trails. | Tracking motion and camera load | Drive ratio study and error budget against exposure time | Double the exposure time |

## What the evaluation measures

Run `node scripts/evaluate-projects.mjs` from the repository root after setup. Each run uses an isolated folder under `.tools`. It starts Studio on a local random port, submits the raw text, reloads the saved interview and calls `node src/mission.ts assess ID`. No case ID, family, reference, output, answer or scoring hint is sent in the request. The [input set](../examples/engineers/projects.json) contains the expected topics and manual engineering challenges.

A passing first interview preserves the original text on reload, asks at most three questions with reasons, matches each of two expected topic expressions, keeps flight-specific requirements off component projects and leaves incomplete requests blocked. A failure exits 1. These expressions check vocabulary and can miss bad interpretations. They do not validate factual accuracy, user satisfaction or completeness of a design. The examples informed the implementation, so the result is a regression score. [Additional tests](../tests/projects.test.mjs) include unseen and mixed briefs, user overrides, conditional and complete confirmation, stale edits, an unsupported run, reload and StrictDoc download.

## Engineering evidence

Run M4 with `node src/main.ts run examples/shelf.json --lightest` or set `lightest: true` on the MCP design call. This ranks the listed stock sizes by increasing thickness because length, width and material are fixed. It stops at the first passing size. The saved specification records the evaluated order. Omitting the option preserves input order.

M4 uses the original shelf worker demonstration. The raw brief supplies a 2 mm limit. The demonstration adds the existing shelf fixture's geometry, stock catalog, load, material model, stress and price constraints. The interview does not automatically supply or infer them. A 300 by 100 mm plate with a 50 N tip load was tested at four thicknesses. The 4 and 6 mm candidates missed the deflection limit. The 8 mm candidate passed deflection but lacked stock. The 10 mm candidate passed at 0.783 mm. At 150 N even the 10 mm candidate failed at 2.348 mm. Both studies used FreeCAD and a local solver with simulated inventory. Neither is physical validation.

The other nineteen examples now have [component studies](engineering-studies.md) with editable numerical inputs, artifacts and change tests. Each example uses a separate synthetic fixture. In particular, load-based sizing does not establish vibration isolation, a dimensional fit check does not establish thermal performance and pin connectivity does not establish electrical ratings.

## Using the interviews

Run `node src/studio.ts` and open http://127.0.0.1:4173. Choose a project idea or type a brief, edit it and select the interview type if needed. When several components are mentioned, check the focus before confirmation. Changing the focus reopens the technical inputs. Export the requirements as StrictDoc. The Studio examples are served locally.

For a CLI override, run `node src/intake.ts new "Design a drill jig for this bracket" --type fixture`. Valid choices are mission, fixture, test, wiring, thermal, mount, enclosure, motion, structure and hardware. New component briefs capture engineering inputs as text. Confirmation records the user's interpretation. It grants no CAD, simulation or manufacturing approval.
