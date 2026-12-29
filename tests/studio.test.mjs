import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { request as httpRequest } from "node:http";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startStudio } from "../src/studio.ts";
import { parseStl } from "../studio/mesh.js";

const id = "aa".repeat(16);
const digest = "ab".repeat(32);
const intakeId = "aa000000-0000-4000-8000-000000000000";
const api = `/api/runs/${id}`;
const sha = (data) => createHash("sha256").update(data).digest("hex");
const json = (value) => JSON.stringify(value);

async function serve(t, options) {
  const { server, url } = await startStudio({ port: 0, ...options });
  t.after(
    () =>
      new Promise((done, reject) => {
        server.close((error) => (error ? reject(error) : done()));
      }),
  );
  return url;
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "hardcode-studio-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const run = join(root, id);
  await mkdir(join(run, "rev-1"), { recursive: true });
  await mkdir(join(run, "rev-2"));
  const spec = {
    max_deflection_mm: 2,
    max_stress_mpa: 80,
    max_price_usd: 25,
    tip_load_n: 50,
  };
  const hashes = {};
  const attempts = [];
  for (const revision of [1, 2]) {
    const dir = `rev-${revision}`;
    const step = `ISO-10303-21; revision ${revision}`;
    const step_sha256 = sha(step);
    const files = {
      "plate.step": step,
      "plate.json": json({ thickness: revision * 2 + 2 }),
      "analysis.json": json({
        deflection_mm: revision === 1 ? 12.2 : 1.8,
        stress_mpa: 56.25,
        step_sha256,
      }),
      "geometry.json": json({ extents_mm: [300, 100, revision * 2 + 2] }),
      "bom.json": json({
        stock: revision === 1 ? null : { available: 3, price_usd: 20 },
        step_sha256,
      }),
      "preview.stl": Buffer.from(
        "solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test",
      ),
    };
    for (const [file, data] of Object.entries(files)) {
      await writeFile(join(run, dir, file), data);
      hashes[`${dir}/${file}`] = sha(data);
    }
    attempts.push({
      revision,
      sku: `shelf-${revision}`,
      checks: {
        "SHELF-DEFLECTION": revision === 2,
        "SHELF-STRESS": true,
        "SHELF-PRICE": revision === 2,
        "SHELF-STOCK": revision === 2,
      },
      step_sha256,
    });
  }
  await writeFile(join(run, "spec.json"), json(spec));
  hashes["spec.json"] = sha(json(spec));
  await writeFile(
    join(run, "events.jsonl"),
    '{"action":"design","revision":1}\n{"action":"rework","revision":1}\n{"action":',
  );
  await writeFile(
    join(run, "state.json"),
    json({ id, cad: "build123d", status: "awaiting_review", attempts, hashes }),
  );
  return { root, run };
}

function raw(url, path, headers = {}) {
  return new Promise((done, reject) => {
    const req = httpRequest(url, { path, headers }, (res) => {
      res.resume().on("end", () => done(res.statusCode));
    });
    req.on("error", reject).end();
  });
}

function post(url, path, data, origin = url) {
  return fetch(url + path, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: json(data),
  });
}

test("serves the local workspace and refuses confirmation without a T04 adapter", async (t) => {
  const root = await fixture(t);
  const url = await serve(t, { runs: root.root });
  const home = await fetch(url);
  assert.match(
    home.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.match(await home.text(), /Hardcode Studio/);
  for (const name of ["studio.css", "app.js", "mesh.js"]) {
    assert.equal((await fetch(`${url}/${name}`)).status, 200);
  }
  assert.deepEqual(await (await fetch(url + "/api/config")).json(), {
    intake: false,
  });
  assert.equal(
    (
      await post(url, `/api/intake/${intakeId}/confirm`, {
        mode: "confirm",
        digest,
      })
    ).status,
    503,
  );
});

test("lists real-format revisions, timeline and exact evidence with reloadable endpoints", async (t) => {
  const { root, run } = await fixture(t);
  const url = await serve(t, { runs: root });
  const list = await (await fetch(url + "/api/runs")).json();
  assert.deepEqual(
    list.map((item) => item.id),
    [id],
  );
  const report = await (await fetch(url + api)).json();
  assert.equal(report.status, "awaiting_review");
  assert.deepEqual(
    report.events.map((item) => item.action),
    ["design", "rework"],
  );
  assert.equal(report.attempts.length, 2);
  const [first, last] = report.attempts;
  const [failed, , , stock] = first.checks;
  assert.equal(failed.verdict, "fail");
  assert.equal(failed.observed, 12.2);
  assert.equal(failed.limit, 2);
  assert.equal(failed.evidence[0].integrity, "verified");
  const output = await fetch(url + failed.evidence[0].url);
  assert.equal(output.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(
    await output.text(),
    await readFile(join(run, "rev-1", "analysis.json"), "utf8"),
  );
  assert.equal(stock.observed, null);
  assert.equal(stock.verdict, "fail");
  assert.ok(last.checks.every((item) => item.verdict === "pass"));
  const stl = await fetch(url + first.preview.url);
  assert.match(stl.headers.get("content-disposition"), /^attachment/);
  assert.equal(parseStl(await stl.arrayBuffer()).length, 9);
  assert.deepEqual(await (await fetch(url + api)).json(), report);
});

test("flags changes and missing evidence, and keeps unaffected check history", async (t) => {
  const { run, root } = await fixture(t);
  await writeFile(
    join(run, "rev-1", "analysis.json"),
    json({ deflection_mm: 1 }),
  );
  await rm(join(run, "rev-2", "preview.stl"));
  const url = await serve(t, { runs: root });
  const report = await (await fetch(url + api)).json();
  assert.equal(report.status, "stale");
  const [listed] = await (await fetch(url + "/api/runs")).json();
  assert.equal(listed.status, report.status);
  assert.deepEqual(
    new Set(report.changed),
    new Set(["rev-1/analysis.json", "rev-2/preview.stl"]),
  );
  assert.equal(report.attempts[0].checks[0].verdict, "stale");
  assert.equal(report.attempts[0].checks[0].savedVerdict, "fail");
  assert.equal(report.attempts[0].checks[3].verdict, "fail");
  assert.equal(report.attempts[1].checks[0].verdict, "pass");
  assert.equal(report.attempts[1].preview, undefined);
});

test("a running shelf report reloads when the producer publishes a revision", async (t) => {
  const { root, run } = await fixture(t);
  const stateFile = join(run, "state.json");
  const completed = await readFile(stateFile, "utf8");
  const state = JSON.parse(completed);
  await writeFile(
    stateFile,
    json({ ...state, status: "running", attempts: [], hashes: undefined }),
  );
  const url = await serve(t, { runs: root });
  const running = await (await fetch(url + api)).json();
  assert.equal(running.status, "running");
  assert.equal(running.attempts[0].checks[0].verdict, "unknown");

  await writeFile(stateFile, completed);
  const reloaded = await (await fetch(url + api)).json();
  assert.equal(reloaded.status, "awaiting_review");
  assert.equal(reloaded.attempts[0].checks[0].verdict, "fail");
});

test("keeps private paths, Windows junctions and cross-origin mutations out of the API", async (t) => {
  const { root, run } = await fixture(t);
  const outsideRoot = join(root, "outside");
  await mkdir(outsideRoot);
  await writeFile(join(outsideRoot, "analysis.json"), '{"private":true}');
  await writeFile(join(run, "private.json"), '{"private":true}');
  await symlink(outsideRoot, join(run, "rev-3"), "junction");
  const url = await serve(t, { runs: root });
  for (const path of [
    `${api}/files/private.json`,
    `${api}/files/rev-3/analysis.json`,
    `${api}/files/../outside/analysis.json`,
    `${api}/files/rev-1%2fanalysis.json`,
    `${api}/files/rev-1/analysis.json:foo`,
    `${api}/files/rev-1\\analysis.json`,
  ]) {
    assert.equal(await raw(url, path), 404, path);
  }
  assert.equal(await raw(url, "/", { host: "attacker.invalid" }), 403);
  assert.equal(
    (
      await post(
        url,
        "/api/intake",
        { brief: "A brief" },
        "http://other.invalid",
      )
    ).status,
    403,
  );
});

test("forwards the exact brief and digest and lets the adapter decide confirmations", async (t) => {
  const state = { id: intakeId, digest, confirmation: null };
  const calls = [];
  const adapter = {
    async create(brief, attachments) {
      calls.push(["create", brief, attachments]);
      return state;
    },
    async show(value) {
      calls.push(["show", value]);
      return state;
    },
    async answer(value, field, answer, expected) {
      calls.push(["answer", value, field, answer, expected]);
      return state;
    },
    async confirm(value, expected, explore) {
      calls.push(["confirm", value, expected, explore]);
      if (expected !== digest)
        throw Object.assign(new Error("Brief digest mismatch."), {
          exitCode: 4,
        });
      return {
        ...state,
        confirmation: {
          digest,
          mode: explore ? "alternatives-only" : "conditional",
        },
      };
    },
  };
  const url = await serve(t, { intake: adapter });
  assert.deepEqual(await (await fetch(url + "/api/config")).json(), {
    intake: true,
  });
  const created = await post(url, "/api/intake", {
    brief: "  20 kg payload, 2 hours, 50 km  ",
    attachments: ["reference: photo"],
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).confirmation, null);
  const path = `/api/intake/${intakeId}`;
  assert.equal((await fetch(url + path)).status, 200);
  assert.equal(
    (
      await post(url, path + "/answer", {
        digest,
        field: "payloadMass",
        value: "18 to 20 kg",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await post(url, path + "/confirm", {
        digest: "aa".repeat(32),
        mode: "confirm",
      })
    ).status,
    409,
  );
  const confirmation = (
    await (
      await post(url, path + "/confirm", { digest, mode: "explore" })
    ).json()
  ).confirmation;
  assert.deepEqual(confirmation, { digest, mode: "alternatives-only" });
  assert.equal(
    (
      await post(url, path + "/confirm", {
        digest,
        mode: "confirm",
        path: "..",
      })
    ).status,
    400,
  );
  assert.equal(
    (await post(url, "/api/intake", { brief: "x".repeat(70_000) })).status,
    413,
  );
  assert.deepEqual(calls, [
    ["create", "  20 kg payload, 2 hours, 50 km  ", ["reference: photo"]],
    ["show", intakeId],
    [
      "answer",
      intakeId,
      "payloadMass",
      { value: "18 to 20 kg", attachments: [] },
      digest,
    ],
    ["confirm", intakeId, "aa".repeat(32), false],
    ["confirm", intakeId, digest, true],
  ]);
});

test("parses binary STL even when the header begins with solid", () => {
  const data = new ArrayBuffer(134);
  const bytes = new Uint8Array(data);
  bytes.set(new TextEncoder().encode("solid binary header"));
  const view = new DataView(data);
  view.setUint32(80, 1, true);
  const coords = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  coords.forEach((number, index) =>
    view.setFloat32(96 + index * 4, number, true),
  );
  assert.deepEqual(parseStl(data), coords);
  view.setFloat32(96, Infinity, true);
  assert.throws(() => parseStl(data), /invalid vertices/);
});

test(
  "reads review artifacts and a failed check from HARDCODE_RUNS",
  { skip: !process.env.HARDCODE_RUNS },
  async (t) => {
    const url = await serve(t);
    const runs = await (await fetch(url + "/api/runs")).json();
    assert.ok(runs.length, "HARDCODE_RUNS contains no shelf reports");
    for (const item of runs.filter((row) => row.attempts > 1)) {
      const report = await (await fetch(`${url}/api/runs/${item.id}`)).json();
      const revision = report.attempts.find(
        (attempt) =>
          attempt.preview &&
          attempt.checks.some((check) => check.verdict === "fail"),
      );
      if (!revision) continue;
      assert.ok(report.events.length);
      const failed = revision.checks.find((check) => check.verdict === "fail");
      const artifact = await fetch(url + failed.evidence[0].url);
      assert.equal(artifact.status, 200);
      assert.match(artifact.headers.get("content-type"), /^text\/plain/);
      assert.match(
        JSON.parse(await artifact.text()).step_sha256,
        /^[a-f0-9]{64}$/,
      );
      const mesh = await fetch(url + revision.preview.url);
      assert.ok(parseStl(await mesh.arrayBuffer()).length > 0);
      t.diagnostic(
        `Run ${item.id}, revision ${revision.revision}: ${failed.id}, ${failed.evidence[0].path}, ${revision.preview.path}`,
      );
      return;
    }
    assert.fail(
      "No multi-revision run with a preserved failed criterion and preview was found.",
    );
  },
);

test("verified shelf links reject changed evidence", async (t) => {
  const { run, root } = await fixture(t);
  const url = await serve(t, { runs: root });
  const report = await (await fetch(url + api)).json();
  const link = url + report.attempts[0].checks[0].evidence[0].url;
  assert.equal((await fetch(link)).status, 200);
  await writeFile(
    join(run, "rev-1", "analysis.json"),
    '{"deflection_mm":0.01}',
  );
  assert.equal((await fetch(link)).status, 409);
});

test("unreadable neighbors do not hide saved shelf runs", async (t) => {
  const { root } = await fixture(t);
  const url = await serve(t, { runs: root });
  const bad = "f".repeat(32);
  await mkdir(join(root, bad));
  for (const state of [null, '{"id":']) {
    if (state) await writeFile(join(root, bad, "state.json"), state);
    const res = await fetch(url + "/api/runs");
    assert.equal(res.status, 200);
    const list = await res.json();
    assert.equal(list.find((x) => x.id === id).status, "awaiting_review");
    assert.equal(list.find((x) => x.id === bad).status, "unreadable");
    assert.equal((await fetch(url + "/api/runs/" + bad)).status, 404);
  }
});
