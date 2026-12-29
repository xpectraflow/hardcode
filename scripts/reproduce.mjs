import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import {
  writeFileSync,
  mkdirSync,
  appendFileSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import assert from "node:assert/strict";
const out = resolve(".tools", "verification-" + Date.now());
mkdirSync(out, { recursive: true });
console.log(out);
const python = resolve(".venv/Scripts/python.exe");
const env = {
  ...process.env,
  TEST_FREECAD: "1",
  HARDCODE_PYTHON: python,
  ORACLE_PYTHON: python,
  ASSEMBLY_PYTHON: python,
  HARDCODE_RUNS: join(out, "runs"),
};
delete env.HARDCODE_STOCK;
const commit = spawnSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).stdout.trim();
function run(name, args, expected = 0) {
  const start = Date.now();
  const r = spawnSync(args[0], args.slice(1), {
    env,
    encoding: "utf8",
    maxBuffer: 20_000_000,
    windowsHide: true,
  });
  writeFileSync(join(out, name + ".out"), r.stdout ?? "");
  writeFileSync(join(out, name + ".err"), r.stderr ?? "");
  const line = {
    commit,
    name,
    command: args,
    exit: r.status,
    expected,
    ms: Date.now() - start,
  };
  console.log(name, r.status, line.ms);
  appendFileSync(join(out, "ledger.jsonl"), JSON.stringify(line) + "\n");
  assert.ifError(r.error);
  assert.equal(r.status, expected, r.stderr?.slice(-500));
  return r.stdout;
}
const cli = (name, args) =>
  JSON.parse(run(name, ["node", "src/" + args[0] + ".ts", ...args.slice(1)]));
const only = process.argv[2];
if (!only || only === "checks") {
  run("types", ["node", "node_modules/typescript/bin/tsc", "--noEmit"]);
  run("style", [
    "node",
    "node_modules/prettier/bin/prettier.cjs",
    "--check",
    "src",
  ]);
  run("lint", [python, "-m", "ruff", "check"]);
  run("baseline", [python, "scripts/baseline.py"]);
  const sample = JSON.parse(readFileSync(".tools/baseline/freecad.out")).id;
  env.ORACLE_SHELF_RUN = env.HARDCODE_SAMPLE_RUN = resolve(
    ".tools",
    "baseline",
    "runs",
    sample,
  );
  env.HARDCODE_RUNS = resolve(".tools", "baseline", "runs");
  run("node", [
    "node",
    "--test",
    "--test-concurrency=1",
    "src/workflow.test.ts",
    ...readdirSync("tests")
      .filter((n) => n.endsWith(".test.mjs"))
      .sort()
      .map((n) => "tests/" + n),
  ]);
  run("pytest", [python, "-m", "pytest", "-q"]);
}
if (!only || only === "replay" || only === "live") {
  const raw = cli("incomplete", [
    "intake",
    "new",
    "20 kg payload, two hours endurance, 50 km range",
  ]);
  assert.equal(cli("blocked", ["mission", "assess", raw.id]).status, "blocked");
  assert.equal(raw.cards.find((c) => c.field === "platform").value, null);
  const fixture = cli("synthetic", ["mission", "fixture"]);
  const confirmed = cli("confirmed", [
    "intake",
    "confirm",
    fixture.id,
    fixture.digest,
  ]);
  assert.equal(confirmed.confirmation.mode, "confirmed");
  for (const n of only === "live" ? [1, 2, 3] : [0]) {
    const mode = n ? "live" : "replay";
    const r = cli(mode + n, [
      "mission",
      "run",
      fixture.id,
      fixture.digest,
      mode,
    ]);
    const result = cli("inspect" + n, ["mission", "inspect", r.folder]);
    assert.equal(result.status, "study_only");
    run("verify" + n, [
      python,
      "-S",
      "hardcode/verify_release.py",
      r.zip,
      "--extract",
      join(out, "unpacked" + n),
    ]);
    const receipt = JSON.parse(
      readFileSync(join(r.folder, "study", "plate-receipt.json")),
    );
    assert.equal(receipt.mode, mode);
    assert.ok(
      receipt.receipts.some(
        (x) => x.result.checks["SHELF-DEFLECTION"] === false,
      ),
    );
    assert.ok(
      receipt.receipts.every((x) => x.provider === (n ? "codex" : "recording")),
    );
    console.log(r.zip);
  }
}
if (only && !["checks", "live", "replay"].includes(only))
  throw Error("Unknown suite");
