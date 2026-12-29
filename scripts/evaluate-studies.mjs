import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { catalogue } from "../src/studies.ts";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
const changes = git("status", "--porcelain");
const destination = resolve(process.argv[2] || "output/studies");
mkdirSync(destination, { recursive: true });
const folder = mkdtempSync(join(destination, commit.slice(0, 8) + "-"));
console.log("Study evidence", folder);
const args = [
  "--test",
  "tests/studies.test.mjs",
  "tests/study-review.test.mjs",
  "tests/study-studio.test.mjs",
  "tests/study-page.test.mjs",
];
const env = { ...process.env, STUDY_EVIDENCE: folder };
delete env.STUDY_CASES;
const test = spawnSync(process.execPath, args, {
  encoding: "utf8",
  env,
  windowsHide: true,
  maxBuffer: 16777216,
});
writeFileSync(join(folder, "tests.tap"), test.stdout + test.stderr);
console.log(test.stdout.slice(-230));
assert.ifError(test.error);
assert.equal(test.status, 0, "Tests failed. See tests.tap");
assert.match(test.stdout, /# skipped 0/);
assert.equal(new Set(catalogue.map((p) => p.id)).size, 19);
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const results = [];
for (const { id, change } of catalogue) {
  const task = join(folder, id);
  const trace = json(join(task, "trace.json"));
  const bundles = [];
  for (const name of ["original", "changed"]) {
    const dir = join(task, name);
    const manifest = join(dir, "manifest.json");
    const { files } = json(manifest);
    assert.deepEqual(
      readdirSync(dir).sort(),
      [...Object.keys(files), "manifest.json"].sort(),
    );
    for (const [f, h] of Object.entries(files))
      assert.equal(digest(join(dir, f)), h);
    const input = json(join(dir, "input.json"));
    const result = json(join(dir, "result.json"));
    assert.equal(input.project, id);
    assert.equal(result.project, id);
    assert.equal(
      result.basis,
      name === "original" ? "fixture" : "user-unverified",
    );
    assert.equal(input.basis, result.basis);
    assert.equal(result.decision, trace.decisions[bundles.length]);
    if (!bundles.length)
      assert.deepEqual(input, json("examples/studies/" + id + ".json"));
    bundles.push({
      path: id + "/" + name,
      basis: result.basis,
      decision: result.decision,
      manifestSha256: digest(manifest),
      files: Object.keys(files),
    });
  }
  results.push({
    id,
    change,
    exitCodes: trace.commands.map((c) => c.exit),
    bundles,
  });
}
const report = {
  commit,
  changes,
  folder,
  command: ["node", ...args],
  exit: test.status,
  node: process.version,
  python: json(join(folder, "A1/original/result.json")).python,
  basis: "fixture",
  results,
};
writeFileSync(
  join(folder, "report.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log("Independently checked", 2 * results.length, "bundles");
