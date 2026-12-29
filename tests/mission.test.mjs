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
