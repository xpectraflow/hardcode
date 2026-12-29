import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { JobStore } from "../src/jobs.ts";

const entry = fileURLToPath(new URL("../src/jobs.ts", import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "hardcode-jobs-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = { env: { ...process.env, HARDCODE_RUNS: root } };
  const invoke = (args, value) =>
    spawnSync(process.execPath, [entry, ...args], {
      ...options,
      encoding: "utf8",
      input: value === undefined ? "" : JSON.stringify(value),
      timeout: 15_000,
    });
  const cli = (args, value) => parseCli(invoke(args, value), args);
  const file = (name, contents) => {
    const path = join(root, name);
    writeFileSync(path, contents);
    return path;
  };
  return { root, file, cli, invoke, options };
}

function parseCli(result, args) {
  assert.equal(result.error, undefined);
  assert.equal(
    result.status,
    args[0] === "complete" && JSON.parse(result.stdout).current === false
      ? 2
      : 0,
    `${args.join(" ")}: ${result.stderr}`,
  );
  return JSON.parse(result.stdout);
}

function startCli(options, args, value) {
  const child = spawn(process.execPath, [entry, ...args], options);
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdin.on("error", () => {});
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (status, signal) =>
      resolve({ status, signal, stdout, stderr }),
    );
  });
  child.stdin.end(JSON.stringify(value));
  return { child, done };
}

test("CLI recovers a worker killed between staging and publish and fences every replay", async (t) => {
  const { root, file, cli, options } = fixture(t);
  cli(["enqueue"], { id: "build", resultSchema: "assembly.v1" });
  cli(["enqueue"], { id: "check", dependencies: ["build"] });
  const first = cli(["claim", "2500"]);
  assert.equal(first.job.id, "build");
  assert.equal(cli(["claim"]), null);
  const bytes = "assembly bytes from interrupted publication";
  const output = file("worker.step", bytes);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const storedPath = cli(["artifact", hash]);
  const firstResult = {
    schema: "assembly.v1",
    files: { assembly: output },
    metadata: { winner: "first" },
  };

  // Let the CLI stage a real file while a separate connection holds the SQLite write lock.
  const lock = new DatabaseSync(join(root, "jobs.sqlite"));
  lock.exec("BEGIN IMMEDIATE");
  const worker = startCli(options, ["complete", first.attempt], firstResult);
  try {
    const deadline = Date.now() + 5000;
    while (
      !existsSync(storedPath) &&
      worker.child.exitCode === null &&
      Date.now() < deadline
    )
      await delay(20);
    assert.equal(readFileSync(storedPath, "utf8"), bytes);
    assert.equal(worker.child.kill("SIGKILL"), true);
    const killed = await worker.done;
    assert.equal(killed.status, null);
    assert.equal(killed.signal, "SIGKILL");
  } finally {
    if (worker.child.exitCode === null && worker.child.signalCode === null)
      worker.child.kill("SIGKILL");
    lock.exec("ROLLBACK");
    lock.close();
    await worker.done;
  }

  assert.equal(cli(["current", "build"]), null);
  await delay(Math.max(0, first.expiresAt - Date.now()) + 25);
  assert.equal(cli(["recover"]), 1);
  assert.equal(cli(["recover"]), 0);
  const second = cli(["claim"]);
  assert.equal(second.ordinal, 2);
  assert.equal(second.generation, first.generation);
  assert.equal(second.inputDigest, first.inputDigest);
  assert.notEqual(second.attempt, first.attempt);
  const secondResult = {
    ...firstResult,
    metadata: { winner: "retry", units: "mm" },
  };
  const reordered = {
    ...secondResult,
    metadata: { units: "mm", winner: "retry" },
  };
  const workerA = startCli(options, ["complete", second.attempt], secondResult);
  const workerB = startCli(options, ["complete", second.attempt], reordered);
  const replies = (await Promise.all([workerA.done, workerB.done])).map(
    (result) => parseCli(result, ["complete", second.attempt]),
  );
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [
    "duplicate",
    "published",
  ]);
  assert.ok(
    replies.every(
      (reply) => reply.current && reply.digest === replies[0].digest,
    ),
  );
  assert.equal(cli(["complete", first.attempt], firstResult).status, "stale");
  assert.equal(
    cli(["complete", second.attempt], firstResult).status,
    "conflict",
  );
  const current = cli(["current", "build"]);
  assert.equal(current.attempt, second.attempt);
  assert.equal(current.digest, replies[0].digest);
  assert.deepEqual(current.result.files.assembly, {
    digest: hash,
    bytes: Buffer.byteLength(bytes),
  });
  assert.deepEqual(
    cli(["history", "build"]).map((attempt) => attempt.state),
    ["expired", "succeeded"],
  );
  const events = cli(["events"]);
  assert.equal(events.filter((event) => event.kind === "published").length, 1);
  assert.deepEqual(
    events
      .filter((event) => event.kind === "result_rejected")
      .map((event) => event.detail.status),
    ["stale", "conflict"],
  );
  assert.deepEqual(
    cli(["events", String(events.at(-2).seq)]),
    events.slice(-1),
  );
  assert.deepEqual(cli(["claim"]).inputs.dependencies.build, {
    attempt: second.attempt,
    digest: current.digest,
  });
});

test("CLI invalidates only declared dependents on evidence revision or modified output", (t) => {
  const { cli, file } = fixture(t);
  cli(["enqueue"], { id: "geometry", evidence: ["dimensions"] });
  cli(["enqueue"], { id: "analysis", dependencies: ["geometry"] });
  cli(["enqueue"], { id: "review", dependencies: ["analysis", "geometry"] });
  cli(["enqueue"], { id: "offers" });
  const offers = cli(["claim"]);
  assert.equal(offers.job.id, "offers");
  cli(["complete", offers.attempt], { metadata: { city: "Bengaluru" } });
  assert.equal(cli(["claim"]), null);
  const source = file("dimensions.txt", "v1");
  const evidence = cli(["evidence", "dimensions", source]);
  const original = cli(["claim"]);
  assert.deepEqual(original.inputs.evidence.dimensions, evidence);
  const firstBuild = {
    files: { assembly: file("assembly.step", "geometry v1") },
  };
  assert.equal(
    cli(["complete", original.attempt], firstBuild).status,
    "published",
  );
  const analysis = cli(["claim"]);
  cli(["complete", analysis.attempt], {});
  const review = cli(["claim"]);
  assert.equal(review.job.id, "review");
  assert.deepEqual(cli(["evidence", "dimensions", source]), evidence);
  assert.equal(cli(["status", "review"]).activeAttempt, review.attempt);

  writeFileSync(source, "v2");
  assert.equal(readFileSync(cli(["artifact", evidence.digest]), "utf8"), "v1");
  const updated = cli(["evidence", "dimensions", source]);
  assert.notEqual(updated.digest, evidence.digest);
  assert.equal(cli(["complete", review.attempt], {}).status, "stale");
  assert.equal(cli(["current", "analysis"]), null);
  assert.equal(cli(["current", "offers"]).attempt, offers.attempt);
  const historical = cli(["complete", original.attempt], firstBuild);
  assert.equal(historical.status, "duplicate");
  assert.equal(historical.current, false);
  assert.equal(cli(["history", "geometry"])[0].state, "succeeded");
  const rebuild = cli(["claim"]);
  assert.equal(rebuild.job.id, "geometry");
  assert.notEqual(rebuild.inputDigest, original.inputDigest);
  assert.deepEqual(rebuild.inputs.evidence.dimensions, updated);
  const secondBuild = { files: { assembly: file("new.step", "geometry v2") } };
  cli(["complete", rebuild.attempt], secondBuild);
  const secondAnalysis = cli(["claim"]);
  cli(["complete", secondAnalysis.attempt], {});
  const secondReview = cli(["claim"]);
  cli(["complete", secondReview.attempt], {});
  const assembly = cli(["current", "geometry"]).result.files.assembly;
  writeFileSync(cli(["artifact", assembly.digest]), "externally modified STEP");
  assert.notEqual(cli(["status", "geometry"]).state, "succeeded");
  assert.equal(cli(["audit"]), 0);
  assert.equal(cli(["current", "geometry"]), null);
  assert.equal(cli(["current", "analysis"]), null);
  assert.equal(cli(["current", "review"]), null);
  assert.equal(cli(["current", "offers"]).attempt, offers.attempt);
  assert.equal(cli(["history", "review"]).at(-1).state, "succeeded");
  const repair = cli(["claim"]);
  assert.equal(repair.job.id, "geometry");
  assert.equal(cli(["complete", repair.attempt], secondBuild).current, true);
  assert.equal(
    cli(["events"]).filter((event) => event.kind === "result_corrupt").length,
    1,
  );
});

test("importable API validates the DAG, retries failures, renews and cancels leases", (t) => {
  const { root, invoke } = fixture(t);
  const store = new JobStore(root);
  try {
    assert.throws(
      () => store.enqueue({ id: "cycle", dependencies: ["cycle"] }),
      /Dependency must already exist/,
    );
    assert.throws(
      () => store.enqueue({ id: "child", dependencies: ["build"] }),
      /Dependency must already exist/,
    );
    store.enqueue({ id: "build", maxAttempts: 1, resultSchema: "build.v1" });
    store.enqueue({ id: "child", dependencies: ["build"] });
    store.enqueue({ id: "child", dependencies: ["build"] });
    assert.throws(() => store.enqueue({ id: "child" }), /different definition/);
    const first = store.claim();
    assert.ok(store.renew(first.attempt, 120_000) > first.expiresAt);
    assert.throws(
      () => store.complete(first.attempt, {}),
      /Expected result schema build.v1/,
    );
    assert.equal(store.fail(first.attempt, "solver error"), "failed");
    assert.equal(store.fail(first.attempt, "solver error"), "duplicate");
    assert.equal(store.fail(first.attempt, "changed error"), "conflict");
    assert.equal(store.status("build").state, "failed");
    assert.equal(store.claim(), null);
    assert.equal(store.retry("build"), true);
    const second = store.claim();
    assert.equal(second.generation, first.generation + 1);
    assert.equal(store.cancel("build"), true);
    assert.equal(store.cancel("build"), false);
    assert.equal(store.renew(second.attempt), null);
    assert.equal(
      store.complete(second.attempt, { schema: "build.v1" }).status,
      "stale",
    );
    assert.equal(store.claim(), null);
    assert.equal(store.retry("build"), true);
    const third = store.claim();
    store.complete(third.attempt, { schema: "build.v1" });
    const child = store.claim();
    assert.equal(child.job.id, "child");
    assert.equal(store.cancel("build"), true);
    assert.equal(store.complete(child.attempt, {}).status, "stale");
    assert.equal(store.history("child")[0].state, "invalidated");
    assert.equal(store.current("build"), null);
    assert.equal(store.claim(), null);
    const invalid = invoke(["claim", "-1"]);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /leaseMs must be an integer/);
  } finally {
    store.close();
  }
});
