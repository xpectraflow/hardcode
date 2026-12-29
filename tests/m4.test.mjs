import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test(
  "M4 selects the lightest feasible shelf regardless of order",
  { skip: !process.env.TEST_FREECAD },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), "m4-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const spec = JSON.parse(readFileSync("examples/shelf.json"));
    function run(thicknesses_mm, tip_load_n, lightest = true) {
      const file = join(root, "input.json");
      writeFileSync(
        file,
        JSON.stringify({ ...spec, thicknesses_mm, tip_load_n }),
      );
      const result = spawnSync(
        process.execPath,
        ["src/main.ts", "run", file, ...(lightest ? ["--lightest"] : [])],
        { encoding: "utf8", env: { ...process.env, HARDCODE_RUNS: root } },
      );
      assert.equal(result.status, 0, result.stderr);
      const state = JSON.parse(result.stdout);
      assert.equal(state.status, "awaiting_review", state.error);
      return state.attempts.map((a) => a.sku);
    }
    for (const order of [
      [10, 6],
      [6, 10],
    ])
      assert.deepEqual(run(order, 20), ["AL-300x100x6"]);
    assert.deepEqual(run([10, 6], 50), ["AL-300x100x6", "AL-300x100x10"]);
    assert.deepEqual(run([10, 6], 20, false), ["AL-300x100x10"]);
  },
);
