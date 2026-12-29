import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// Run from the product checkout. This file can live in a separate worktree.
const cwd = process.cwd();
const sourcingImpacts = [
  "sourcing",
  "offers",
  "freight",
  "lead-time",
  "vendor-eligibility",
];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "hardcode-redteam-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  function run(entry, args, expected = 0, nodeArgs = []) {
    const cli = resolve(cwd, "src", `${entry}.ts`);
    const result = spawnSync(process.execPath, [...nodeArgs, cli, ...args], {
      cwd,
      env: { ...process.env, HARDCODE_RUNS: root },
      encoding: "utf8",
      windowsHide: true,
      timeout: 180_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(
      result.status,
      expected,
      `${cli} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`,
    );
    return {
      output: result.stdout.trim() ? JSON.parse(result.stdout) : null,
      error: result.stderr,
    };
  }

  const intake = (...args) => run("intake", args).output;
  const mission = (...args) => run("mission", args).output;
  const answer = (view, field, value) =>
    intake("answer", view.id, field, value, "--expected", view.digest);
  const confirm = (view) => intake("confirm", view.id, view.digest);
  return { root, run, intake, mission, answer, confirm };
}

function card(view, field) {
  const found = view.cards.find((candidate) => candidate.field === field);
  assert.ok(found, `Expected requirement card ${field}`);
  return found;
}

function includesAll(actual, expected) {
  for (const value of expected) {
    assert.ok(
      actual.includes(value),
      `Missing ${value} in ${actual.join(", ")}`,
    );
  }
}

test("unseen and original briefs ask before assigning a platform or operating geography", (t) => {
  const { root, run, intake, mission, confirm } = fixture(t);
  for (const brief of [
    "20 kg payload, two hours endurance, 50 km range",
    "Keep a 650 g sample cassette usable for 35 minutes while it travels 4 km between pick-up points",
  ]) {
    const draft = intake("new", brief);
    assert.equal(draft.rawBrief, brief);
    assert.equal(draft.confirmation, null);
    for (const field of ["platform", "site", "shipCity", "assemblyCity"]) {
      assert.equal(card(draft, field).value, null, field);
    }
    assert.ok(draft.questions.length <= 3);
    includesAll(
      draft.questions.map(({ field }) => field),
      ["objective", "payloadKind"],
    );
    assert.equal(mission("assess", draft.id).status, "blocked");
    assert.equal(confirm(draft).confirmation.mode, "conditional");
    assert.equal(mission("assess", draft.id).status, "blocked");
    assert.match(
      run("mission", ["run", draft.id, draft.digest, "replay"], 1).error,
      /current confirmed fixture/i,
    );
  }
  assert.equal(existsSync(join(root, "studies")), false);
});

test("contradictory cargo thresholds gate the mission until corrected and reviewed", (t) => {
  const { run, intake, mission, answer } = fixture(t);
  const draft = intake(
    "new",
    "Carry at least 2 kg, at most 700 g, for 45 minutes",
  );
  assert.equal(card(draft, "payloadMass").status, "disputed");
  assert.ok(draft.conflicts.length > 0);
  run("intake", ["confirm", draft.id, draft.digest], 5);
  const explored = intake("confirm", draft.id, draft.digest, "--explore");
  assert.equal(explored.confirmation.mode, "alternatives-only");
  assert.equal(mission("assess", draft.id).status, "blocked");

  const corrected = answer(explored, "payloadMass", "650 to 700 g");
  assert.deepEqual(corrected.conflicts, []);
  assert.deepEqual(card(corrected, "payloadMass").value, {
    min: 0.65,
    max: 0.7,
    unit: "kg",
  });
  assert.equal(corrected.confirmation, null);
  assert.match(
    run("intake", ["confirm", draft.id, draft.digest], 4).error,
    new RegExp(corrected.digest),
  );
  assert.deepEqual(intake("show", draft.id), corrected);
});

test("intake resumes exactly once after the CLI exits before journal publication", (t) => {
  const { root, run, intake, answer } = fixture(t);
  const draft = intake("new", "Survey a dry channel after winter runoff");
  const preload = join(root, "interrupt.mjs");
  // Exit with a staged entry on disk, before the atomic link publishes it.
  writeFileSync(
    preload,
    `
    import fs from "node:fs/promises";
    import { syncBuiltinESMExports } from "node:module";
    fs.link = () => process.exit(86);
    syncBuiltinESMExports();
  `,
  );
  const objective = "Record debris accumulation at bridge supports";
  const args = [
    "answer",
    draft.id,
    "objective",
    objective,
    "--expected",
    draft.digest,
  ];
  assert.equal(
    run("intake", args, 86, ["--import", pathToFileURL(preload).href]).output,
    null,
  );
  const journal = join(root, "intake", draft.id);
  assert.ok(readdirSync(journal).some((name) => name.startsWith(".pending-")));
  assert.deepEqual(intake("show", draft.id), draft);

  const resumed = answer(draft, "objective", objective);
  assert.equal(resumed.answers.length, 1);
  assert.equal(card(resumed, "objective").value, objective);
  assert.deepEqual(answer(resumed, "objective", objective), resumed);
  assert.deepEqual(intake("show", draft.id), resumed);
});

test("payload and imaging edits reopen affected downstream decisions", (t) => {
  const { intake, mission, answer, confirm, run } = fixture(t);
  let view = intake("new", "Image settlement markers along a canal embankment");
  for (const [field, value] of Object.entries({
    objective: "Measure visible surface movement along the embankment",
    payloadKind: "imaging",
    payloadMass: "350 g",
    imagingMode: "corridor",
    corridorCoverage: "35 m wide with 80% along-track overlap",
    platform: "Conventional fixed wing",
    stability: "Pointing error below 2 degrees during each mapping pass",
  })) {
    view = answer(view, field, value);
  }
  const reviewed = confirm(view);
  const station = answer(reviewed, "imagingMode", "stationary");
  assert.equal(station.confirmation, null);
  assert.equal(card(station, "platform").value, null);
  assert.equal(card(station, "stability").value, null);
  includesAll(station.changePreview.latest.reopened, [
    "platform",
    "stability",
    "corridorCoverage",
  ]);
  includesAll(station.changePreview.latest.invalidated, [
    "architecture",
    "stability",
    "performance",
    "verification",
  ]);
  assert.match(station.comparisonNotes.join(" "), /screen out.*fixed-wing/i);
  assert.equal(mission("assess", station.id).status, "blocked");

  const heavier = answer(station, "payloadMass", "550 g");
  assert.deepEqual(card(heavier, "payloadMass").value, {
    min: 0.55,
    max: 0.55,
    unit: "kg",
  });
  includesAll(heavier.changePreview.latest.invalidated, [
    "geometry",
    "mass",
    "loads",
    "performance",
    "verification",
  ]);
  assert.match(
    run(
      "intake",
      ["answer", view.id, "platform", "compare", "--expected", reviewed.digest],
      4,
    ).error,
    new RegExp(heavier.digest),
  );
  assert.deepEqual(intake("show", view.id), heavier);
});

test("delivery and operating altitude invalidate different work and unknown shipping stays unknown", (t) => {
  const { root, run, intake, mission, answer, confirm } = fixture(t);
  const nominal = confirm(mission("fixture"));
  assert.equal(mission("assess", nominal.id).city, "Bengaluru");
  const delhi = answer(
    answer(nominal, "shipCity", "Delhi"),
    "shipPin",
    "110001",
  );
  assert.deepEqual(
    new Set(delhi.changePreview.invalidatedSinceLastReview),
    new Set(sourcingImpacts),
  );
  for (const field of ["site", "siteElevation", "operatingHeight"]) {
    assert.deepEqual(card(delhi, field), card(nominal, field));
  }
  assert.equal(mission("assess", delhi.id).status, "blocked");
  const reviewedDelhi = confirm(delhi);
  const assessedDelhi = mission("assess", delhi.id);
  assert.equal(assessedDelhi.status, "fixture-only");
  assert.equal(assessedDelhi.city, "Delhi");

  run("intake", ["answer", delhi.id, "siteElevation", "350 m AGL"], 2);
  assert.deepEqual(intake("show", delhi.id), reviewedDelhi);
  const altitude = answer(reviewedDelhi, "siteElevation", "350 m MSL");
  assert.equal(card(altitude, "siteElevation").datum, "MSL");
  assert.equal(card(altitude, "operatingHeight").datum, "AGL");
  assert.deepEqual(card(altitude, "shipPin"), card(reviewedDelhi, "shipPin"));
  includesAll(altitude.changePreview.latest.invalidated, [
    "atmosphere",
    "performance",
    "verification",
  ]);
  for (const impact of sourcingImpacts) {
    assert.ok(
      !altitude.changePreview.latest.invalidated.includes(impact),
      impact,
    );
  }
  confirm(altitude);
  assert.equal(mission("assess", altitude.id).status, "unsupported");

  const source = (file) => resolve(cwd, "examples", "sourcing", `${file}.json`);
  const offers = JSON.parse(readFileSync(source("fixture-offers"), "utf8"));
  for (const offer of offers.offers.filter(
    ({ shipTo }) => shipTo.city === "Delhi",
  )) {
    Object.assign(offer, {
      shipsToDestination: null,
      freightMinor: null,
      leadTimeDays: null,
    });
  }
  const offerFile = join(root, "offers.json");
  writeFileSync(offerFile, JSON.stringify(offers));
  const { output: comparison } = run(
    "sourcing",
    [
      "compare",
      source("manufacturer-snapshot"),
      offerFile,
      source("fixture-request"),
    ],
    1,
  );
  const [delhiOffers, bengaluruOffers] = ["Delhi", "Bengaluru"].map((city) =>
    comparison.cities.find(({ destination }) => destination.city === city),
  );
  assert.equal(delhiOffers.status, "unresolved");
  assert.deepEqual(delhiOffers.cheapestOfferIds, []);
  assert.ok(delhiOffers.offers.length > 0);
  for (const offer of delhiOffers.offers) {
    assert.equal(offer.status, "unknown");
    assert.equal(offer.landedCostMinor, null);
    includesAll(
      offer.issues.map(({ code }) => code),
      ["unknown-shipping", "unknown-lead-time"],
    );
  }
  assert.equal(bengaluruOffers.status, "eligible");
});

test("prescribed unsupported platforms cannot start a synthetic study", (t) => {
  const { root, run, intake, mission, answer, confirm } = fixture(t);
  for (const platform of [
    "Conventional fixed wing",
    "Rail-mounted camera trolley",
  ]) {
    const nominal = mission("fixture");
    const reviewed = confirm(
      answer(intake("show", nominal.id), "platform", platform),
    );
    assert.equal(reviewed.confirmation.mode, "confirmed");
    assert.equal(card(reviewed, "platform").value, platform);
    const result = mission("assess", reviewed.id);
    assert.equal(result.status, "unsupported");
    assert.ok(result.reason);
    run("mission", ["run", reviewed.id, reviewed.digest, "replay"], 1);
    assert.equal(existsSync(join(root, "studies")), false);
  }
});

test("a hard platform exclusion cannot silently qualify for the synthetic study", (t) => {
  const { mission, answer, confirm } = fixture(t);
  const excluded = confirm(
    answer(
      mission("fixture"),
      "exclusions",
      "Battery-electric multirotors are prohibited at the test site",
    ),
  );
  assert.equal(excluded.confirmation.mode, "confirmed");
  assert.equal(card(excluded, "exclusions").priority, "exclusion");
  assert.equal(mission("assess", excluded.id).status, "unsupported");
});

test("a stale published study retains delivery impacts after the new digest is confirmed", (t) => {
  const { run, mission, answer, confirm } = fixture(t);
  const baseline = confirm(mission("fixture"));
  const { folder } = mission("run", baseline.id, baseline.digest, "replay");
  assert.equal(mission("inspect", folder).status, "study_only");

  const revised = answer(
    answer(baseline, "shipCity", "Delhi"),
    "shipPin",
    "110001",
  );
  const before = run("mission", ["inspect", folder], 2).output;
  assert.equal(before.status, "stale");
  assert.deepEqual(before.changed, ["brief"]);
  assert.deepEqual(new Set(before.impacts), new Set(sourcingImpacts));
  run("mission", ["refresh", folder, revised.digest], 1);
  confirm(revised);
  assert.match(
    run("mission", ["run", baseline.id, baseline.digest, "replay"], 1).error,
    /current confirmed fixture/i,
  );
  const after = run("mission", ["inspect", folder], 2).output;
  assert.deepEqual(after.changed, ["brief"]);
  assert.deepEqual(new Set(after.impacts), new Set(sourcingImpacts));
  const indexPath = join(folder, "published.json");
  const assembly = join(folder, "study/assembly/assembly.step");
  const report = join(folder, "study/assembly/report.json");
  const originals = [indexPath, assembly, report].map((p) => readFileSync(p));
  const digestOf = (p) =>
    createHash("sha256").update(readFileSync(p)).digest("hex");
  const localIndex = JSON.parse(originals[0]);
  const fake = JSON.parse(originals[2]);
  writeFileSync(
    assembly,
    readFileSync(join(folder, "study/assembly/parts/mount.step")),
  );
  fake.artifacts["assembly.step"] = digestOf(assembly);
  writeFileSync(report, JSON.stringify(fake));
  localIndex.files["assembly/assembly.step"] = digestOf(assembly);
  localIndex.files["assembly/report.json"] = digestOf(report);
  writeFileSync(indexPath, JSON.stringify(localIndex));
  assert.ok(
    run("mission", ["inspect", folder], 2).output.changed.includes(
      "assembly/assembly.step",
    ),
  );
  assert.match(
    run("mission", ["refresh", folder, revised.digest], 1).error,
    /intact published/,
  );
  [indexPath, assembly, report].forEach((p, i) =>
    writeFileSync(p, originals[i]),
  );
  const updated = mission("refresh", folder, revised.digest);
  assert.equal(updated.shipCity, "Delhi");
  assert.equal(updated.assemblyCity, "Bengaluru");
  assert.equal(updated.reused.newModelCalls, 0);
  assert.deepEqual(updated.fixtureOffers, ["pi-delhi"]);
  assert.equal(mission("inspect", updated.folder).status, "study_only");
  for (const file of [
    "assembly/assembly.FCStd",
    "assembly/assembly.step",
    "simulation/structural-raw.json",
    "simulation/mission-raw.json",
    "plate-receipt.json",
  ]) {
    assert.deepEqual(
      readFileSync(join(folder, "study", file)),
      readFileSync(join(updated.folder, "study", file)),
    );
  }
  const local = confirm(answer(revised, "assemblyCity", "Delhi"));
  assert.equal(
    mission("refresh", updated.folder, local.digest).manufacturing,
    "gaps",
  );
  const moved = confirm(answer(local, "siteElevation", "300 m MSL"));
  run("mission", ["refresh", updated.folder, moved.digest], 1);
});
