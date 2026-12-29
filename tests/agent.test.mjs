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

test("replay uses the fingerprinted catalog through all worker calls", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prices-"));
  const path = join(root, "stock.json"),
    stock = JSON.parse(readFileSync("examples/stock.json"));
  writeFileSync(path, JSON.stringify(stock));
  const env = {
    HARDCODE_RUNS: process.env.HARDCODE_RUNS,
    HARDCODE_STOCK: process.env.HARDCODE_STOCK,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(env))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    rmSync(root, { recursive: true, force: true });
  });
  process.env.HARDCODE_RUNS = root;
  process.env.HARDCODE_STOCK = path;
  const { study } = await import("../src/agent.ts");
  const pending = study(
    "replay",
    "examples/shelf.json",
    "examples/agent/recording.json",
  );
  stock["AL-300x100x10"].price_usd = 24;
  writeFileSync(path, JSON.stringify(stock));
  const result = await pending;
  assert.equal(result.receipts.at(-1).result.bom.stock.price_usd, 21);
  await assert.rejects(
    study("replay", "examples/shelf.json", "examples/agent/recording.json"),
    /inputs changed/,
  );
});
