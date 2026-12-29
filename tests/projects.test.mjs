import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { intakeStore } from "../src/intake.ts";
import { startStudio } from "../src/studio.ts";

async function studio(t) {
  mkdirSync(".tools", { recursive: true });
  const runs = mkdtempSync(resolve(".tools/engineers-"));
  const { server, url } = await startStudio({
    port: 0,
    runs,
    intake: intakeStore(runs),
  });
  t.after(async () => {
    await new Promise((done) => server.close(done));
    rmSync(runs, { recursive: true, force: true });
  });
  async function send(path, payload, expected = 200) {
    const r = await fetch(
      url + path,
      payload
        ? {
            method: "POST",
            headers: { origin: url, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        : {},
    );
    assert.equal(r.status, expected, path);
    if (path.endsWith(".sdoc")) {
      assert.match(r.headers.get("content-disposition"), /^attachment/);
      return r.text();
    }
    return r.json();
  }
  function cli(file, args, code = 0) {
    const r = spawnSync(process.execPath, ["src/" + file + ".ts", ...args], {
      encoding: "utf8",
      env: { ...process.env, HARDCODE_RUNS: runs },
    });
    assert.equal(r.status, code, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : null;
  }
  return { send, cli };
}

test("all Studio examples are editable, reload and export with the right interview", async (t) => {
  const { send } = await studio(t);
  const rows = JSON.parse(readFileSync("examples/engineers/projects.json"));
  const examples = await send("/api/examples");
  assert.equal(examples.length, 20);
  for (const [i, p] of rows.entries()) {
    const { id, title, brief } = p;
    assert.deepEqual(examples[i], { id, title, brief });
    const view = await send("/api/intake", { brief }, 201);
    assert.equal(view.project?.kind ?? "mission", p.family, id);
    const path = "/api/intake/" + view.id;
    const q = view.questions[0].field;
    const amended = await send(path + "/answer", {
      field: q,
      value: "unknown",
      digest: view.digest,
    });
    assert.ok(amended.blockers.includes(q));
    assert.ok(!amended.questions.some((x) => x.field === q));
    assert.deepEqual(await send(path), amended);
    await send(
      path + "/confirm",
      { mode: "confirm", digest: view.digest },
      409,
    );
    const review = await send(path + "/confirm", {
      mode: "confirm",
      digest: amended.digest,
    });
    assert.equal(review.confirmation.mode, "conditional");
    const doc = await send(path + "/requirements.sdoc");
    assert.ok(doc.includes(review.digest) && doc.includes("conditional"));
  }
});

test("new enclosure can be corrected, confirmed and amended without flight or design claims", async (t) => {
  const { send, cli } = await studio(t);
  const brief =
    "A sealed housing around a gearbox, including its mounting bracket";
  const { projectOptions } = await send("/api/config");
  assert.ok(projectOptions.enclosure);
  await send("/api/intake", { brief, projectKind: "constructor" }, 400);
  let v = await send("/api/intake", { brief, projectKind: "enclosure" }, 201);
  const path = "/api/intake/" + v.id;
  assert.equal(v.project.kind, "enclosure");
  assert.equal(
    cli("intake", ["new", brief, "--type", "motion"]).project.kind,
    "motion",
  );
  assert.equal(
    cli("intake", ["new", "A sensor mount", "--type", "mission"]).project,
    undefined,
  );
  await send(
    path + "/answer",
    { field: "duration", value: "2 h", digest: v.digest },
    400,
  );
  for (const [field, value] of Object.entries({
    envelope: "90 by 60 by 45 mm",
    access: "15 mm above the connector",
    acceptance: "Fit the plug without removing the cover",
  })) {
    v = await send(path + "/answer", { field, value, digest: v.digest });
  }
  const confirmed = await send(path + "/confirm", {
    digest: v.digest,
    mode: "confirm",
  });
  assert.equal(confirmed.confirmation.mode, "confirmed");
  const verdict = cli("mission", ["assess", v.id]);
  assert.equal(verdict.status, "unsupported");
  assert.equal(verdict.concepts, undefined);
  cli("mission", ["run", v.id, v.digest, "replay"], 1);
  assert.ok((await send(path + "/requirements.sdoc")).includes("Fit the plug"));
  const next = await send(path + "/answer", {
    field: "envelope",
    value: "100 by 60 by 45 mm",
    digest: v.digest,
  });
  assert.equal(next.confirmation, null);
  assert.ok(next.changePreview.invalidatedSinceLastReview.includes("geometry"));
  assert.equal(cli("mission", ["assess", v.id]).status, "blocked");
});

test("unseen requests distinguish the part from the trip", async (t) => {
  const { cli } = await studio(t);
  for (const [brief, kind] of [
    ["Clamp a new adapter plate to my drill press", "mount"],
    ["Locate two castings with a workholding jig", "fixture"],
    ["Replace our worn cable loom", "wiring"],
    ["Make a folding linkage for a display sign", "motion"],
    ["Build an adjustable calibration rig for a scale", "test"],
    ["Fly a sensor on a 4 km route", "mission"],
    ["20 kg payload, two hours endurance, 50 km range", "mission"],
  ]) {
    const v = cli("intake", ["new", brief]);
    assert.equal(v.project?.kind ?? "mission", kind, brief);
  }
});

test("the requested test bench takes priority over a reused locating fixture", async (t) => {
  const { cli } = await studio(t);
  const brief =
    "Build a test bench to measure the force needed to peel labels from glass jars. Reuse our existing locating fixture. It must resolve 0.05 N over 0 to 25 N and be calibrated against certified weights.";
  let v = cli("intake", ["new", brief]);
  const update = (field, text, exit = 0) =>
    cli("intake", ["answer", v.id, field, text, "--expected", v.digest], exit);
  assert.equal(v.project.kind, "test");
  assert.deepEqual(
    v.questions.map((q) => q.field),
    ["focus", "measurementRange", "calibration"],
  );
  update("datum", "Jar shoulder", 2);
  update("focus", "not applicable", 2);
  update("calibration", "not applicable", 2);
  v = update("measurementRange", "0 to 25 N");
  v = update("calibration", "Certified weights");
  v = update("acceptance", "Resolve 0.05 N");
  assert.equal(
    cli("intake", ["confirm", v.id, v.digest]).confirmation.mode,
    "conditional",
  );
  v = update("focus", "test");
  assert.equal(
    cli("intake", ["confirm", v.id, v.digest]).confirmation.mode,
    "confirmed",
  );
  v = update("focus", "fixture");
  assert.equal(v.confirmation, null);
  assert.deepEqual(v.blockers, ["datum", "repeatability", "acceptance"]);
  v = update("focus", "test");
  assert.deepEqual(v.blockers, [
    "measurementRange",
    "calibration",
    "acceptance",
  ]);
});

test("explicit bracket scope wins over incidental mission language", async (t) => {
  const { send } = await studio(t);
  for (const brief of [
    "Design a bracket to carry a payload on our existing test bench. Only the bracket is in scope.",
    "Design a bracket to carry a payload on our test bench.",
  ]) {
    const view = await send("/api/intake", { brief }, 201);
    assert.equal(view.project?.kind, "mount");
    assert.equal(
      view.questions.some((q) => q.field === "payloadKind"),
      false,
    );
  }
  const trip = await send(
    "/api/intake",
    {
      brief:
        "Design a drone to carry a payload with a bracket over a 50 km route.",
    },
    201,
  );
  assert.equal(trip.project?.kind ?? "mission", "mission");
});
