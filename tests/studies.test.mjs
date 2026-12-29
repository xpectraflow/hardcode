import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  existsSync,
} from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const cases =
  process.env.STUDY_CASES?.split(",") ??
  readdirSync("tests/studies")
    .map((n) => n.split(".")[0])
    .sort();
mkdirSync(".tools", { recursive: true });
const output = process.env.STUDY_EVIDENCE;
const root = mkdtempSync(resolve(".tools/studies-"));
const decisions = {
  A1: ["candidate", "candidate"],
  A2: ["rework", "candidate"],
  A3: ["shortlist", "no match"],
  A4: ["coverage only", "coverage only"],
  A5: ["screened", "rework"],
  M1: ["candidate", "candidate"],
  M2: ["candidate", "rework"],
  M3: ["candidate", "repack"],
  M5: ["candidate", "rework"],
  V1: ["candidate", "rework"],
  V2: ["consistent", "pin mismatch"],
  V3: ["joint flags", "joint flags"],
  V4: ["compare", "compare"],
  V5: ["candidate", "rework"],
  S1: ["tracking", "fixed"],
  S2: ["candidate", "candidate"],
  S3: ["fit trial", "rework"],
  S4: ["reference test required", "still air test required"],
  S5: ["candidate", "rework"],
};
let commands;
console.log(root);
function cli(expected, ...args) {
  const r = spawnSync(process.execPath, ["src/studies.ts", ...args], {
    env: { ...process.env, HARDCODE_RUNS: root },
    encoding: "utf8",
    timeout: 200000,
    windowsHide: true,
  });
  commands.push({ argv: ["node", "src/studies.ts", ...args], exit: r.status });
  assert.ifError(r.error);
  assert.equal(r.status, expected, args.join(" ") + " " + r.stderr);
  return expected === 1 ? r.stderr : JSON.parse(r.stdout);
}
for (const id of cases)
  test(
    id + " nominal, amendment, invalid input, retry and stale evidence",
    async (t) => {
      commands = [];
      const { change, check, invalid } = await import(
        "./studies/" + id + ".mjs"
      );
      const draft = cli(0, "example", id);
      assert.equal(draft.project, id);
      const file = join(root, id + ".json");
      function run(spec) {
        writeFileSync(file, JSON.stringify(spec));
        const s = cli(0, "run", file);
        assert.equal(s.result.basis, spec.basis);
        assert.equal(s.result.project, id);
        assert.equal(cli(0, "inspect", s.folder, file).status, "current");
        t.diagnostic(
          JSON.stringify({
            folder: s.folder,
            decision: s.result.decision,
            files: s.files,
          }),
        );
        return s;
      }
      const initial = run(draft);
      const altered = structuredClone(draft);
      altered.basis = "user-unverified";
      Object.assign(altered.inputs, change);
      const updated = run(altered);
      assert.deepEqual(cli(2, "inspect", initial.folder, file).changed, [
        "source",
      ]);
      assert.deepEqual(
        [initial.result.decision, updated.result.decision],
        decisions[id],
      );
      assert.notDeepEqual(updated.result.values, initial.result.values);
      const artifact = (s, name) => {
        const b = readFileSync(join(s.folder, name));
        assert.ok(b.length > 0);
        return b;
      };
      check(
        assert,
        initial.result.values,
        updated.result.values,
        (name, second = false) => artifact(second ? updated : initial, name),
      );
      const bad = structuredClone(draft);
      bad.basis = "user-unverified";
      Object.assign(bad.inputs, invalid);
      writeFileSync(file, JSON.stringify(bad));
      assert.match(
        cli(1, "run", file),
        /validation error|ValueError|Invalid|Expected|Duplicate|Must|Missing/i,
      );
      const retry = run(draft);
      assert.deepEqual(retry.result, initial.result);
      const path = join(retry.folder, "result.json");
      writeFileSync(path, "{}");
      assert.deepEqual(cli(2, "inspect", retry.folder).changed, [
        "result.json",
      ]);
      if (output) {
        const folder = join(output, id);
        mkdirSync(folder);
        for (const [name, s] of [
          ["original", initial],
          ["changed", updated],
        ])
          cpSync(s.folder, join(folder, name), { recursive: true });
        writeFileSync(
          join(folder, "invalid.json"),
          JSON.stringify(bad, null, 2),
        );
        writeFileSync(
          join(folder, "trace.json"),
          JSON.stringify(
            {
              id,
              commands,
              decisions: decisions[id],
              retryTamperFolder: retry.folder,
            },
            null,
            2,
          ),
        );
      }
      assert.ok(existsSync(join(initial.folder, "manifest.json")));
    },
  );
