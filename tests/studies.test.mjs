import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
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
const root = mkdtempSync(resolve(".tools/studies-"));
console.log(root);
function cli(expected, ...args) {
  const r = spawnSync(process.execPath, ["src/studies.ts", ...args], {
    env: { ...process.env, HARDCODE_RUNS: root },
    encoding: "utf8",
    timeout: 200000,
    windowsHide: true,
  });
  assert.ifError(r.error);
  assert.equal(r.status, expected, args.join(" ") + " " + r.stderr);
  return expected === 1 ? r.stderr : JSON.parse(r.stdout);
}
for (const id of cases)
  test(
    id + " nominal, amendment, invalid input, retry and stale evidence",
    async (t) => {
      const { change, check, invalid } = await import(
        "./studies/" + id + ".mjs"
      );
      const draft = cli(0, "example", id);
      assert.equal(draft.project, id);
      const file = join(root, id + ".json");
      function run(spec) {
        writeFileSync(file, JSON.stringify(spec));
        const s = cli(0, "run", file);
        assert.equal(s.result.basis, "fixture");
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
      Object.assign(altered.inputs, change);
      const updated = run(altered);
      assert.deepEqual(cli(2, "inspect", initial.folder, file).changed, [
        "source",
      ]);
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
      assert.ok(existsSync(join(initial.folder, "manifest.json")));
    },
  );
