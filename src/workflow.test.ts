import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { results, designSchema } from "./workers.ts";

test("worker responses reject invalid dimensions and nonfinite results", () => {
  assert.throws(() =>
    results.cad.parse({ extents_mm: [3, 4], volume_mm3: 12 }),
  );
  assert.throws(() =>
    results.analysis.parse({ stress_mpa: 5, deflection_mm: Infinity }),
  );
  assert.throws(() => results.inventory.parse({ available: -1, price_usd: 3 }));
  assert.equal(results.inventory.parse(null), null);
  assert.throws(() => designSchema.parse({ spec: {} }));
});

test("previous Windows paths, one review and missing evidence", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "hardcode-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.HARDCODE_RUNS = root;
  const { inspect, review, directory } = await import("./workflow.ts");
  const id = "a".repeat(32);
  assert.throws(() => directory("../state.json"));
  const run = directory(id),
    rev = join(run, "rev-1");
  mkdirSync(rev, { recursive: true });
  const sha = createHash("sha256").update("{}").digest("hex");
  for (const file of ["analysis.json", "bom.json"])
    writeFileSync(join(rev, file), "{}");
  writeFileSync(
    join(run, "state.json"),
    JSON.stringify({
      status: "awaiting_review",
      attempts: [{ revision: 1 }],
      hashes: { "rev-1\\bom.json": sha, "rev-1\\analysis.json": sha },
    }),
  );
  assert.deepEqual(inspect(id).changed, []);
  review(id, "accepted", "test");
  assert.throws(
    () => review(id, "rejected", "duplicate"),
    /Cannot review accepted/,
  );
  const path = join(run, "decision.json");
  const saved = JSON.parse(readFileSync(path, "utf8"));
  for (const patch of [
    { revision: 2 },
    { run_id: "b".repeat(32) },
    { state_sha256: sha },
  ]) {
    writeFileSync(path, JSON.stringify({ ...saved, ...patch }));
    assert.equal(inspect(id).status, "stale");
  }
  writeFileSync(path, JSON.stringify(saved));
  rmSync(join(rev, "bom.json"));
  const state = inspect(id);
  assert.equal(state.status, "stale");
  assert.deepEqual(state.changed, ["rev-1/bom.json"]);
  assert.equal(state.attempts[0].bom, undefined);
});
