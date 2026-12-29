import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
test("validate through CLI, reject mutations and retry", (t) => {
  const d = mkdtempSync(join(tmpdir(), "contract-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const sample = JSON.parse(readFileSync("examples/contracts/sample.json"));
  function run(input) {
    const path = join(d, "sample.json");
    writeFileSync(path, JSON.stringify(input));
    return spawnSync(process.execPath, ["src/main.ts", "validate", path], {
      encoding: "utf8",
    });
  }
  for (const change of [
    (x) => (x.requirements[0].limit.unit = "h"),
    (x) => (x.parts[0].mass.unit = "oz"),
    (x) => (x.parts[0].id = "project"),
    (x) => delete x.jobs[0].source,
    (x) => (x.jobs[0].source = "\u200b"),
    (x) => (x.jobs[0].source = "\u0000"),
    (x) => (x.releases[0].candidate = "missing"),
    (x) => (x.parts[0].mass.tolerance = -1),
  ]) {
    const x = structuredClone(sample);
    change(x);
    assert.equal(run(x).status, 1);
  }
  const ok = run(sample);
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), sample);
});
