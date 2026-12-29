import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
test("role boundary and replay with real local workers", (t) => {
  const d = mkdtempSync(join(tmpdir(), "agent-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const path = join(d, "recording.json");
  function run(proposals, mode = "replay") {
    writeFileSync(
      path,
      JSON.stringify(
        Array.isArray(proposals) ? { ...valid, proposals } : proposals,
      ),
    );
    return spawnSync(
      process.execPath,
      ["src/agent.ts", mode, "examples/shelf.json", path],
      { encoding: "utf8", env: { ...process.env, HARDCODE_RUNS: d } },
    );
  }
  const valid = JSON.parse(readFileSync("examples/agent/recording.json"));
  assert.match(run(valid, "live").stderr, /cannot accept recorded/);
  assert.equal(run([{ ...valid.proposals[0], tool: "review" }]).status, 1);
  assert.match(
    run([{ ...valid.proposals[0], thickness_mm: 99 }]).stderr,
    /Unexpected/,
  );
  assert.match(
    run({ ...valid, fingerprint: "wrong" }).stderr,
    /Replay inputs changed/,
  );
  const ok = run(valid);
  assert.equal(ok.status, 0, ok.stderr);
  const summary = JSON.parse(ok.stdout);
  assert.equal(summary.mode, "replay");
  assert.deepEqual(
    summary.receipts.map((r) => r.status),
    ["exhausted", "exhausted", "awaiting_review"],
  );
  for (const r of summary.receipts) assert.equal(r.provider, "recording");
});
