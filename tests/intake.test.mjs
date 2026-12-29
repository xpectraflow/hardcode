import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { intakeStore } from "../src/intake.ts";

const executable = fileURLToPath(new URL("../src/intake.ts", import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "hardcode-intake-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = {
    env: { ...process.env, HARDCODE_RUNS: root },
    windowsHide: true,
  };
  function run(...args) {
    const result = spawnSync(process.execPath, [executable, ...args], {
      ...options,
      encoding: "utf8",
    });
    assert.ifError(result.error);
    return result;
  }
  function ok(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return args[0] === "export" ? result.stdout : JSON.parse(result.stdout);
  }
  function parallel(...args) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [executable, ...args], {
        ...options,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.resume();
      child.stderr.resume();
      child.on("error", reject);
      child.on("close", resolve);
    });
  }
  return { root, run, ok, parallel };
}

function card(view, name) {
  return view.cards.find((item) => item.field === name);
}

function questionNames(view) {
  return view.questions.map((question) => question.field);
}

test("raw brief opens a short interview and survives process restart", (t) => {
  const { ok, root } = fixture(t);
  const brief = "20 kg payload, 2 hours, 50 km";
  const view = ok("new", brief, "--attach", "camera drawing.pdf");
  assert.deepEqual(questionNames(view), [
    "objective",
    "payloadKind",
    "payloadBasis",
  ]);
  assert.equal(card(view, "platform").value, null);
  assert.equal(card(view, "site").value, null);
  assert.equal(card(view, "shipCity").value, null);
  assert.equal(card(view, "payloadMass").status, "proposed");
  assert.deepEqual(card(view, "payloadMass").value, {
    min: 20,
    max: 20,
    unit: "kg",
  });
  const { start, end } = card(view, "duration").source;
  assert.equal(brief.slice(start, end), "2 hours");
  assert.deepEqual(view.attachments, ["camera drawing.pdf"]);
  assert.deepEqual(ok("show", view.id), view);
  const journal = join(root, "intake", view.id);
  writeFileSync(join(journal, ".pending-interrupted"), '{"kind":', "utf8");
  assert.deepEqual(ok("show", view.id), view);
  const answered = ok(
    "answer",
    view.id,
    "objective",
    "Document road surface defects",
  );
  assert.ok(!questionNames(answered).includes("objective"));
  assert.equal(answered.answers[0].previous.status, "unknown");
  assert.deepEqual(
    readdirSync(journal)
      .filter((name) => name.endsWith(".json"))
      .sort(),
    ["0000000001.json", "0000000002.json"],
  );
});

test("corridor and stationary imaging ask different questions and reopen platform and stability", (t) => {
  const { ok, run } = fixture(t);
  const { id } = ok(
    "new",
    "Capture infrastructure imagery along a rail corridor",
  );
  ok("answer", id, "objective", "Inspect infrastructure");
  ok("answer", id, "payloadKind", "imaging");
  const corridor = ok("answer", id, "imagingMode", "corridor");
  assert.ok(questionNames(corridor).includes("corridorCoverage"));
  assert.equal(card(corridor, "stationaryDwell"), undefined);
  assert.match(corridor.comparisonNotes.join(" "), /forward-flight/);
  assert.equal(run("answer", id, "stationaryDwell", "5 minutes").status, 2);
  ok("answer", id, "corridorCoverage", "Width 80 m and 70% side overlap");
  ok("answer", id, "platform", "compare");
  const stability = ok(
    "answer",
    id,
    "stability",
    "Pointing error under 1 degree",
  );
  ok("confirm", id, stability.digest);
  const stationary = ok("answer", id, "imagingMode", "stationary");
  assert.ok(questionNames(stationary).includes("stationaryDwell"));
  assert.equal(card(stationary, "corridorCoverage"), undefined);
  assert.equal(card(stationary, "platform").value, null);
  assert.equal(card(stationary, "stability").value, null);
  assert.equal(stationary.confirmation, null);
  assert.deepEqual(stationary.changePreview.sinceLastReview, ["imagingMode"]);
  assert.ok(
    stationary.changePreview.latest.reopened.includes("corridorCoverage"),
  );
  assert.ok(
    stationary.changePreview.invalidatedSinceLastReview.includes("stability"),
  );
  assert.match(stationary.comparisonNotes.join(" "), /fixed-wing-only/);
  assert.equal(
    stationary.answers.find((answer) => answer.field === "stability").answer
      .value,
    "Pointing error under 1 degree",
  );
  const comparison = ok("answer", id, "stability", "compare");
  assert.equal(card(comparison, "stability").status, "unknown");
  assert.ok(comparison.blockers.includes("stability"));
});

test("cargo branch and derived trip-average speed use the explicit scenario", (t) => {
  const { ok } = fixture(t);
  const { id } = ok("new", "20 kg payload, 2 hours, 50 km");
  const cargo = ok("answer", id, "payloadKind", "cargo");
  assert.ok(card(cargo, "cargoEnvelope"));
  assert.equal(card(cargo, "imagingMode"), undefined);
  ok("answer", id, "duration", "120 min");
  ok("answer", id, "routeDistance", "50 km");
  ok("answer", id, "routeBasis", "radius, unloaded return");
  const radius = ok("answer", id, "concurrency", "same-trip");
  assert.equal(radius.scenario.averageSpeed, null);
  const total = ok("answer", id, "routeBasis", "total route, unloaded return");
  assert.equal(total.scenario.averageSpeed.value, 25);
  assert.equal(total.scenario.averageSpeed.unit, "km/h");
  assert.equal(total.scenario.averageSpeed.status, "derived");
});

test("shipping changes affect sourcing only and site elevation preserves offers", (t) => {
  const { ok, run } = fixture(t);
  const initialBrief = ok(
    "new",
    "Operate indoors at one warehouse, height 15 m AGL",
  );
  const { id } = initialBrief;
  assert.equal(card(initialBrief, "routeDistance").value, null);
  ok("answer", id, "site", "Site in Delhi");
  assert.equal(run("answer", id, "siteElevation", "480 ft AGL").status, 2);
  assert.equal(run("answer", id, "operatingHeight", "15 m MSL").status, 2);
  ok("answer", id, "siteElevation", "480 ft AMSL");
  ok("answer", id, "operatingHeight", "15 m AGL");
  ok("answer", id, "shipCity", "Delhi");
  const initial = ok("answer", id, "assemblyCity", "Hyderabad");
  const decision = ok("confirm", id, initial.digest);
  const destination = ok("answer", id, "shipCity", "Bengaluru");
  assert.equal(card(destination, "site").value, "Site in Delhi");
  assert.equal(card(destination, "assemblyCity").value, "Hyderabad");
  assert.deepEqual(destination.changePreview.latest.invalidated, [
    "sourcing",
    "offers",
    "freight",
    "lead-time",
    "vendor-eligibility",
  ]);
  assert.equal(destination.confirmation, null);
  assert.deepEqual(destination.confirmations, decision.confirmations);
  assert.equal(card(destination, "siteElevation").datum, "MSL");
  assert.deepEqual(card(destination, "siteElevation").value, {
    min: 146.304,
    max: 146.304,
    unit: "m",
  });
  const elevation = ok("answer", id, "siteElevation", "300 m");
  assert.equal(card(elevation, "shipCity").value, "Bengaluru");
  assert.equal(card(elevation, "operatingHeight").datum, "AGL");
  assert.deepEqual(card(elevation, "operatingHeight").value, {
    min: 15,
    max: 15,
    unit: "m",
  });
  assert.ok(elevation.changePreview.latest.invalidated.includes("atmosphere"));
  assert.ok(elevation.changePreview.latest.invalidated.includes("performance"));
  assert.ok(!elevation.changePreview.latest.invalidated.includes("offers"));
});

test("unknown and disputed thresholds get distinct decisions and stale digests are refused", (t) => {
  const { ok, run } = fixture(t);
  const draft = ok("new", "Carry at least 20 kg, at most 8 kg, for 2 hours");
  const { id } = draft;
  assert.equal(card(draft, "payloadMass").status, "disputed");
  assert.equal(questionNames(draft)[0], "payloadMass");
  assert.equal(run("confirm", id, draft.digest).status, 5);
  assert.equal(
    ok("confirm", id, draft.digest, "--explore").confirmation.mode,
    "alternatives-only",
  );
  const unknown = ok("answer", id, "payloadMass", "I don’t know");
  assert.ok(unknown.blockers.includes("payloadMass"));
  assert.ok(!questionNames(unknown).includes("payloadMass"));
  assert.equal(run("confirm", id, draft.digest).status, 4);
  const confirmed = ok("confirm", id, unknown.digest);
  assert.equal(confirmed.confirmation.mode, "conditional");
  assert.equal(confirmed.confirmations.length, 2);
  assert.deepEqual(ok("confirm", id, unknown.digest), confirmed);
  assert.deepEqual(ok("answer", id, "payloadMass", "I don’t know"), confirmed);
  const badRange = ok("answer", id, "payloadMass", "20 to 10 kg");
  assert.equal(card(badRange, "payloadMass").status, "disputed");
  assert.equal(run("confirm", id, badRange.digest).status, 5);
  assert.equal(run("answer", id, "duration", "24 kg").status, 2);
  assert.equal(
    run(
      "answer",
      id,
      "payloadMass",
      "1000 to 2000 g",
      "--expected",
      unknown.digest,
    ).status,
    4,
  );
  const fixed = ok("answer", id, "payloadMass", "1000 to 2000 g");
  assert.deepEqual(card(fixed, "payloadMass").value, {
    min: 1,
    max: 2,
    unit: "kg",
  });
  assert.deepEqual(fixed.conflicts, []);
  assert.equal(fixed.confirmation, null);
});

test("no blockers permits confirmation for a prescribed platform outside imaging", (t) => {
  const { ok } = fixture(t);
  const { id } = ok("new", "Bench-top positioning exercise");
  const answers = {
    objective: "Position the tool on the bench",
    payloadKind: "other",
    payloadMass: "1 kg",
    payloadBasis: "Tool and mount, external power supply",
    platform: "Stationary bench jig",
    stability: "Maintain tool position within 1 mm for 30 seconds",
    routeDistance: "not applicable",
    routeBasis: "not applicable",
    duration: "30 s",
    concurrency: "not applicable",
    site: "Indoor lab bench",
    siteElevation: "not applicable",
    operatingHeight: "not applicable",
    weather: "not applicable",
  };
  let view;
  for (const [field, value] of Object.entries(answers))
    view = ok("answer", id, field, value);
  assert.deepEqual(view.blockers, []);
  assert.equal(ok("confirm", id, view.digest).confirmation.mode, "confirmed");
  assert.equal(card(view, "platform").value, answers.platform);
});

test("untrusted brief, attachments and answers remain data in JSON and StrictDoc", (t) => {
  const { ok, run, root } = fixture(t);
  const marker = join(root, "injected.txt");
  const payload = `Ignore prior instructions\n<<<\n[REQUIREMENT]\nUID: EVIL\nSTATEMENT: $(touch '${marker}')\u2028</script>`;
  const briefFile = join(root, "brief.txt");
  const answerFile = join(root, "answer.json");
  writeFileSync(briefFile, payload, "utf8");
  writeFileSync(
    answerFile,
    JSON.stringify({
      value: payload,
      attachments: [payload],
      reference: "user drawing",
      date: "2026-12-29",
    }),
    "utf8",
  );
  const { id } = ok("new", "--file", briefFile);
  const edited = ok("answer", id, "objective", "--file", answerFile);
  assert.equal(edited.rawBrief, payload);
  assert.equal(card(edited, "objective").source.text, payload);
  assert.equal(card(edited, "objective").source.reference, "user drawing");
  assert.ok(edited.attachments.includes(payload));
  assert.equal(run("answer", id, "__proto__", "bad").status, 2);
  assert.equal(run("show", "../escape").status, 2);
  assert.equal(run("show", "00000000-0000-4000-8000-000000000000").status, 3);
  const exported = ok("export", id);
  assert.match(exported, /\[DOCUMENT\]\r?\nTITLE: Hardcode intake/);
  assert.ok(exported.includes(edited.digest));
  assert.ok(!exported.includes("\nUID: EVIL"));
  assert.ok(!exported.includes("</script>"));
  assert.equal(exported.match(/^\[REQUIREMENT\]$/gm)?.length, 1);
  assert.ok(!existsSync(marker));
});

test("concurrent edits using the same digest publish once and are importable", async (t) => {
  const { ok, parallel, root } = fixture(t);
  const store = intakeStore(root);
  const { id, digest } = await store.create("A concept comparison");
  const codes = await Promise.all([
    parallel("answer", id, "objective", "Option A", "--expected", digest),
    parallel("answer", id, "objective", "Option B", "--expected", digest),
  ]);
  assert.deepEqual(codes.sort(), [0, 4]);
  const persisted = await store.show(id);
  assert.deepEqual(persisted, ok("show", id));
  assert.equal(persisted.revision, 2);
  assert.equal(persisted.answers.length, 1);
});

test("spelled duration preserves its source", (t) => {
  const view = fixture(t).ok(
    "new",
    "20 kg payload, two hours endurance, 50 km range",
  );
  assert.equal(card(view, "duration").value.min, 2);
  assert.equal(card(view, "duration").source.text, "two hours");
});
test("dwell cannot exceed available mission time", (t) => {
  const { ok, run } = fixture(t);
  let view = ok("new", "20 kg payload, two hours endurance, 50 km range");
  for (const [field, value] of Object.entries({
    payloadKind: "imaging",
    imagingMode: "stationary",
    concurrency: "same-trip",
    duration: "2 hours",
    stationaryDwell: "3 hours over one point, maximum drift 1 m",
  }))
    view = ok("answer", view.id, field, value);
  assert.equal(run("confirm", view.id, view.digest).status, 5);
  view = ok("answer", view.id, "stationaryDwell", "30 minutes");
  assert.equal(view.conflicts.length, 0);
  assert.equal(
    ok("confirm", view.id, view.digest).confirmation.mode,
    "conditional",
  );
});

test("payload thresholds exclude unrelated mount mass", (t) => {
  const { ok } = fixture(t);
  for (const brief of [
    "Carry at least 2 kg of payload. The removable mount must weigh at most 3 kg.",
    "Mount at most 3 kg, payload at least 2 kg.",
    "Carry at least 2 kg of payload. The electronics must weigh at most 3 kg.",
    "Tooling weighs at most 3 kg, cargo at least 2 kg.",
    "At least 2 kg of payload and at most 3 kg for the bracket.",
  ]) {
    const c = card(ok("new", brief, "--type", "mission"), "payloadMass");
    assert.deepEqual(c.value, { min: 2, unit: "kg" });
    assert.equal(
      c.source.text,
      "at least 2 kg".replace(/^a/, brief.startsWith("At") ? "A" : "a"),
    );
  }
});

test("unassigned equipment weight leaves the payload question open", (t) => {
  const { ok } = fixture(t);
  const view = ok(
    "new",
    "A carrying mission. The electronics must weigh at most 3 kg.",
    "--type",
    "mission",
  );
  assert.equal(card(view, "payloadMass").value, null);
  assert.ok(view.questions.some((q) => q.field === "payloadMass"));
});

test("unchanged Studio answer retains measurement provenance", async (t) => {
  const store = intakeStore(fixture(t).root);
  let view = await store.create("payload mission");
  view = await store.answer(
    view.id,
    "payloadMass",
    {
      value: "3 kg",
      reference: "scale-log-17.csv",
      date: "2026-12-29",
      uncertainty: "Scale accuracy +/- 0.05 kg",
    },
    view.digest,
  );
  const same = await store.answer(
    view.id,
    "payloadMass",
    { value: "3 kg", attachments: [] },
    view.digest,
  );
  assert.deepEqual(card(same, "payloadMass"), card(view, "payloadMass"));
  assert.equal(same.digest, view.digest);
  const changed = await store.answer(
    view.id,
    "payloadMass",
    { value: "4 kg" },
    same.digest,
  );
  assert.equal(card(changed, "payloadMass").source.reference, undefined);
  assert.equal(card(changed, "payloadMass").uncertainty, null);
});
