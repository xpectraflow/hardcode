import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
test("confirmation gates a fixture, rework is visible and evidence goes stale", (t) => {
  const root = mkdtempSync(join(tmpdir(), "mission-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function cli(cmd, args, code = 0) {
    const r = spawnSync(process.execPath, ["src/" + cmd + ".ts", ...args], {
      encoding: "utf8",
      env: { ...process.env, HARDCODE_RUNS: root },
    });
    assert.equal(r.status, code, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : null;
  }
  const initial = cli("intake", [
    "new",
    "20 kg payload, two hours endurance, 50 km range",
  ]);
  assert.equal(cli("mission", ["assess", initial.id]).status, "blocked");
  const { id, digest } = cli("mission", ["fixture"]);
  cli("mission", ["run", id, digest, "replay"], 1);
  cli("intake", ["confirm", id, digest]);
  const { folder } = cli("mission", ["run", id, digest, "replay"]);
  const inspect = (code = 0) => cli("mission", ["inspect", folder], code);
  assert.equal(inspect().status, "study_only");
  const study = join(folder, "study");
  const stale = join(study, "stale-analysis.json");
  writeFileSync(
    stale,
    readFileSync(join(study, "trials/1/rev-1/analysis.json")),
  );
  assert.deepEqual(inspect(2).changed, ["stale-analysis.json"]);
  rmSync(stale);
  const pack = (expected) => {
    const r = spawnSync(
      ".venv/Scripts/python.exe",
      [
        "-m",
        "hardcode.release",
        join(study, "trials/3"),
        join(folder, "review.zip"),
        study,
      ],
      { encoding: "utf8" },
    );
    assert.equal(r.status, expected, r.stderr);
    return r.stderr;
  };
  for (const name of [
    "budget-input",
    "fixture-offers",
    "fixture-request",
    "manufacturer-snapshot",
  ]) {
    const file = join(study, name + ".json");
    const saved = readFileSync(file);
    const edit = JSON.parse(saved);
    if (name === "budget-input") edit.scenario.speed_kmh = 10;
    else if (name === "fixture-offers")
      for (const offer of edit.offers) offer.stock = 0;
    else edit.version = 2;
    writeFileSync(file, JSON.stringify(edit));
    assert.match(pack(1), /input digest/i);
    writeFileSync(file, saved);
  }
  const drawing = join(study, "assembly/drawings/mount.svg");
  const svg = readFileSync(drawing);
  rmSync(drawing);
  assert.match(pack(1), /mount.svg/);
  writeFileSync(drawing, svg);
  const summaryPath = join(study, "summary.json");
  const original = readFileSync(summaryPath);
  const summary = JSON.parse(original);
  assert.equal(summary.manufacturing, "shortlisted");
  writeFileSync(summaryPath, JSON.stringify({ ...summary, energyWh: 0 }));
  assert.match(pack(1), /energy disagrees/);
  writeFileSync(summaryPath, original);
  const request = join(study, "planning/2-request.json");
  const beforeRequest = readFileSync(request);
  const wrong = JSON.parse(beforeRequest);
  wrong.input.receipts = [];
  writeFileSync(request, JSON.stringify(wrong));
  assert.match(pack(1), /Planner inputs/);
  writeFileSync(request, beforeRequest);
  pack(0);
  const receipts = JSON.parse(
    readFileSync(join(folder, "study", "plate-receipt.json")),
  ).receipts;
  assert.equal(receipts[0].result.checks["SHELF-DEFLECTION"], false);
  assert.equal(receipts[1].result.checks["SHELF-STOCK"], false);
  const step = join(folder, "study", "assembly", "assembly.step");
  const bytes = readFileSync(step);
  writeFileSync(step, "modified");
  assert.deepEqual(inspect(2).changed, ["assembly/assembly.step"]);
  writeFileSync(step, bytes);
  assert.equal(inspect().status, "study_only");
  const amended = cli("intake", ["answer", id, "payloadMass", "20 kg"]);
  assert.deepEqual(inspect(2).changed, ["brief"]);
  cli("mission", ["run", id, digest, "replay"], 1);
  cli("intake", ["confirm", id, amended.digest]);
  assert.notEqual(cli("mission", ["assess", id]).status, "fixture-only");
});
