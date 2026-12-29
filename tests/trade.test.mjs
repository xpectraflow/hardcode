import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
test("synthetic budget under substitution, impossible input and retry", (t) => {
  const d = mkdtempSync(join(tmpdir(), "trade-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const path = join(d, "spec.json");
  function run(change = () => {}) {
    const input = JSON.parse(readFileSync("examples/trade/case.json"));
    change(input);
    writeFileSync(path, JSON.stringify(input));
    const r = spawnSync(
      ".venv/Scripts/python.exe",
      ["-m", "hardcode.trade", path],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  const a = run();
  assert.equal(a.candidates.length, 3);
  assert.equal(a.preferred, "demo-0");
  const heavier = run((x) => (x.scenario.payload_kg += 0.1));
  assert.ok(heavier.candidates[0].energyWh > a.candidates[0].energyWh);
  assert.equal(run((x) => (x.scenario.payload_kg = 20)).preferred, null);
  assert.equal(run((x) => (x.scenario.bus = "other")).preferred, null);
  assert.equal(run((x) => (x.scenario.hours = 0.05)).preferred, null);
  const limited = (min, max = 3, cap = 0.5) =>
    run((x) => {
      x.variants = [
        {
          ...x.variants[0],
          curve_kg_w: [
            [min, 150],
            [max, 215],
          ],
          max_pack_kg: cap,
        },
      ];
    });
  const feasible = limited(1.7);
  assert.equal(feasible.preferred, "demo-0");
  const result = feasible.candidates[0];
  assert.ok(Math.abs(result.massKg - 1.815294118) < 1e-6);
  assert.ok(Math.abs(result.energyWh - 43.835294) < 1e-5);
  assert.equal(limited(2.1).preferred, null);
  assert.equal(limited(1.7, 1.75).preferred, null);
  assert.equal(limited(1.7, 3, 0.36).preferred, null);
  assert.deepEqual(limited(1.7), feasible);
  const slow = run((x) => {
    x.variants[0].max_pack_kg = 1e12;
    x.variants[0].curve_kg_w = [
      [1, 1],
      [1e50, 4.3e52],
    ];
  });
  assert.match(slow.candidates[0].constraint, /converge/);
  assert.deepEqual(run(), a);
});
