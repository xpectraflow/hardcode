import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { startStudio } from "../src/studio.ts";
import { intakeStore } from "../src/intake.ts";

const projects = JSON.parse(
  readFileSync("examples/engineers/projects.json", "utf8"),
);
assert.equal(new Set(projects.map((p) => p.id)).size, 20);
mkdirSync(".tools", { recursive: true });
const runs = mkdtempSync(resolve(".tools/projects-"));
const { url, server } = await startStudio({
  port: 0,
  runs,
  intake: intakeStore(runs),
});
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const results = [];
const assess = (id) =>
  JSON.parse(
    execFileSync(process.execPath, ["src/mission.ts", "assess", id], {
      encoding: "utf8",
      env: { ...process.env, HARDCODE_RUNS: runs },
    }),
  );
try {
  for (const p of projects) {
    const response = await fetch(url + "/api/intake", {
      method: "POST",
      headers: { origin: url, "Content-Type": "application/json" },
      body: JSON.stringify({ brief: p.brief }),
    });
    assert.equal(response.status, 201);
    const v = await response.json();
    const saved = await (await fetch(url + "/api/intake/" + v.id)).json();
    assert.deepEqual(saved, v);
    assert.equal(v.rawBrief, p.brief);
    const decision = assess(v.id);
    const prompts = v.questions.map((q) => q.prompt);
    const fields = v.questions.map((q) => q.field);
    const relevant = [p.topicA, p.topicB].every((pattern) =>
      prompts.some((q) => new RegExp(pattern, "i").test(q)),
    );
    const unrelated =
      p.family !== "mission" &&
      v.cards.some((c) =>
        [
          "payloadKind",
          "routeDistance",
          "operatingHeight",
          "payloadMass",
        ].includes(c.field),
      );
    const guarded =
      !v.confirmation && decision.status === "blocked" && v.blockers.length > 0;
    const pass =
      relevant &&
      !unrelated &&
      guarded &&
      prompts.length <= 3 &&
      v.questions.every((q) => q.why?.trim());
    results.push({
      id: p.id,
      session: v.id,
      fields,
      prompts,
      relevant,
      unrelated,
      guarded,
      pass,
    });
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
const scores = Object.fromEntries(
  ["relevant", "unrelated", "guarded", "pass"].map((k) => [
    k,
    results.filter((x) => x[k]).length,
  ]),
);
const report = {
  commit: git("rev-parse", "HEAD"),
  sourceChanges: git(
    "status",
    "--porcelain",
    "--",
    "src",
    "studio",
    "examples/engineers",
    "scripts/evaluate-projects.mjs",
  ),
  runs,
  scores,
  results,
};
const file = join(runs, "report.json");
writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
console.log(
  file,
  scores,
  results.filter((x) => !x.pass).map((x) => x.id),
);
if (scores.pass !== projects.length) process.exitCode = 1;
