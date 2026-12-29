import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const input = resolve(process.argv[2]);
const read = (path) => JSON.parse(readFileSync(path));
mkdirSync(".tools", { recursive: true });
const runs = mkdtempSync(resolve(".tools/engineering-"));
const env = { ...process.env, HARDCODE_RUNS: runs };
const row = read(join(input, "trace-matrix.json")).rows.find(
  (r) => r.requirement_id === "SHELF-DEFLECTION",
);
const sha = (path) =>
  createHash("sha256")
    .update(readFileSync(join(input, path)))
    .digest("hex");
const plate = read(join(input, row.inputs.plate)),
  spec = read(join(input, row.inputs.spec));
const analysis = read(join(input, row.measurement.path));
const calculated =
  (4 * spec.tip_load_n * plate.length ** 3) /
  (69000 * plate.width * plate.thickness ** 3);
const state = read(join(input, "shelf/state.json"));
assert.equal(sha(row.cad["plate.step"]), row.step_sha256);
assert.equal(analysis.step_sha256, row.step_sha256);
assert.ok(Math.abs(calculated - row.measurement.value) < 1e-8);
assert.equal(analysis.deflection_mm, row.measurement.value);
assert.equal(spec.max_deflection_mm, row.criterion.limit);
assert.ok(calculated <= row.criterion.limit);
const copy = join(runs, state.id);
cpSync(join(input, "shelf"), copy, { recursive: true });
function invoke(args, expected = 0) {
  const result = spawnSync(args[0], args.slice(1), {
    env,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, expected, result.stderr);
  const output = result.stdout.trim();
  console.log(
    JSON.stringify({
      args,
      exit: result.status,
      output: output.startsWith("{") ? JSON.parse(output) : output,
    }),
  );
  return output;
}
invoke(["git", "rev-parse", "HEAD"]);
console.log(
  JSON.stringify({ input, copy, row, plate, spec, analysis, calculated }),
);
const check = (expected) =>
  JSON.parse(
    invoke(["node", "src/main.ts", "inspect", state.id, "--strict"], expected),
  );
assert.equal(check(0).status, "awaiting_review");
const path = join(copy, "spec.json");
const original = readFileSync(path);
writeFileSync(path, JSON.stringify({ ...spec, tip_load_n: 150 }));
const changed = check(2);
assert.equal(changed.status, "stale");
assert.ok(changed.changed.includes("spec.json"));
invoke(
  ["node", "src/main.ts", "review", state.id, "accepted", "verification-only"],
  1,
);
const rebuilt = JSON.parse(
  invoke(["node", "src/main.ts", "run", path, "--cad", "freecad"]),
);
const newResult = JSON.parse(
  invoke(["node", "src/main.ts", "inspect", rebuilt.id, "--strict"], 2),
);
assert.equal(newResult.status, "exhausted");
assert.equal(newResult.attempts[0].checks["SHELF-DEFLECTION"], false);
assert.ok(
  Math.abs(newResult.attempts[0].analysis.deflection_mm - 3 * calculated) <
    1e-7,
);
writeFileSync(path, original);
assert.equal(check(0).status, "awaiting_review");
