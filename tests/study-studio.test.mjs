import { readdirSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { startStudio } from "../src/studio.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
test("Studio lists the studies, runs each worker, serves artifacts and blocks stale data", async (t) => {
  mkdirSync(".tools", { recursive: true });
  const runs = mkdtempSync(resolve(".tools/studio-eval-"));
  const { url, server } = await startStudio({ port: 0, runs });
  t.after(() => server.close());
  const get = (path) => fetch(url + path);
  const post = (data, origin = url) =>
    fetch(url + "/api/studies", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin },
      body: typeof data === "string" ? data : JSON.stringify(data),
    });
  assert.match(await (await get("/")).text(), /studies.html/);
  for (const ext of ["html", "js", "css"])
    assert.equal((await get("/studies." + ext)).status, 200);
  const catalogue = await (await get("/api/studies")).json();
  assert.equal(new Set(catalogue.map((p) => p.id)).size, 19);
  assert.ok(!catalogue.some((p) => p.id === "M4"));
  assert.equal((await post({}, "http://invalid")).status, 403);
  assert.equal((await post("a".repeat(65537))).status, 413);
  assert.equal(
    (
      await post(
        '{"project":"A1","project":"A4","inputs":{},"basis":"fixture"}',
      )
    ).status,
    422,
  );
  assert.equal(
    (await post({ project: "A1", basis: "fixture", inputs: {} })).status,
    422,
  );
  const modified = {
    ...catalogue.find((p) => p.id === "V1").inputs,
    board_width_mm: 116,
  };
  const falseFixture = await post({
    project: "V1",
    basis: "fixture",
    inputs: modified,
  });
  assert.equal(falseFixture.status, 422);
  assert.match((await falseFixture.json()).error, /fixture claim/);
  assert.deepEqual(readdirSync(resolve(runs, "projects")), []);
  for (const { id, inputs } of catalogue) {
    const response = await post({ project: id, inputs, basis: "fixture" });
    const data = await response.json();
    assert.equal(response.status, 201, JSON.stringify(data));
    assert.equal(data.result.project, id);
    const path = "/api/studies/" + data.id + "/";
    for (const name of [...data.files, "manifest.json"]) {
      const file = await get(path + name);
      assert.equal(file.status, 200, path + name);
      assert.ok((await file.arrayBuffer()).byteLength > 0);
    }
    if (id === "V1") {
      assert.equal(data.result.decision, "candidate");
      writeFileSync(resolve(runs, "projects", data.id, "input.json"), "{}");
      assert.equal((await get(path + "bezel.step")).status, 409);
      assert.equal((await get(path + "missing.txt")).status, 404);
      const changed = await (
        await post({
          project: id,
          basis: "user-unverified",
          inputs: { ...inputs, board_width_mm: 130 },
        })
      ).json();
      assert.equal(changed.result.decision, "rework");
      assert.equal(changed.result.basis, "user-unverified");
      assert.ok(!changed.files.includes("bezel.step"));
    }
  }
  t.diagnostic("Studio runs " + runs);
});
