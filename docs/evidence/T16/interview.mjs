import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
mkdirSync(".tools", { recursive: true });
const env = {
  ...process.env,
  HARDCODE_RUNS: mkdtempSync(resolve(".tools/interview-")),
  HARDCODE_STUDIO_PORT: "0",
};
let child, url;
async function start() {
  child = spawn(process.execPath, ["src/studio.ts"], {
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
  url = (await once(child.stdout, "data"))[0]
    .toString()
    .match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  assert.equal((await fetch(url)).status, 200);
}
async function stop() {
  const done = once(child, "exit");
  child.kill();
  await done;
}
async function request(route, payload, status = 200) {
  const response = await fetch(
    url + "/api/intake" + route,
    payload
      ? {
          method: "POST",
          headers: { origin: url, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      : {},
  );
  const view = await response.json();
  console.log(
    JSON.stringify({
      route,
      payload,
      status: response.status,
      revision: view.revision,
      questions: view.questions,
      blockers: view.blockers,
      error: view.error,
      confirmation: view.confirmation?.mode,
    }),
  );
  assert.equal(response.status, status);
  return view;
}
console.log(
  JSON.stringify({
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    runs: env.HARDCODE_RUNS,
  }),
);
try {
  await start();
  const initial = await request(
    "",
    { brief: "20 kg payload, two hours endurance, 50 km range" },
    201,
  );
  const id = "/" + initial.id;
  const value = (key) => initial.cards.find((c) => c.field === key).value;
  assert.equal(value("platform"), null);
  assert.equal(value("site"), null);
  assert.equal(value("payloadMass").min, 20);
  assert.equal(value("duration").min, 2);
  assert.equal(value("routeDistance").min, 50);
  const partial = await request(id + "/confirm", {
    digest: initial.digest,
    mode: "confirm",
  });
  assert.equal(partial.confirmation.mode, "conditional");
  assert.equal(
    JSON.parse(
      execFileSync(process.execPath, ["src/mission.ts", "assess", initial.id], {
        encoding: "utf8",
        env,
      }),
    ).status,
    "blocked",
  );
  let v = initial;
  async function answer(field, value) {
    v = await request(id + "/answer", { digest: v.digest, field, value });
  }
  await answer("objective", "Survey a building from one point");
  await answer("payloadKind", "imaging");
  await stop();
  await start();
  assert.deepEqual(await request(id), v);
  await request(
    id + "/answer",
    { digest: initial.digest, field: "platform", value: "compare" },
    409,
  );
  for (const [field, value] of Object.entries({
    imagingMode: "stationary",
    payloadMass: "20 kg",
    payloadBasis: "Includes camera, enclosure, mount and power",
    platform: "compare",
    routeBasis: "total route",
    routeDistance: "50 km",
    duration: "2 hours",
    concurrency: "same-trip",
    stationaryDwell: "10 minutes, within 1 m",
    imagingGoal: "Read a 5 cm marker",
    stability: "Within 1 degree during observation",
    site: "Example site",
    siteElevation: "220 m MSL",
    operatingHeight: "25 m AGL",
    weather: "Dry, 20 C, still",
    shipCity: "Delhi",
    shipPin: "110001",
    assemblyCity: "Bengaluru",
  }))
    await answer(field, value);
  const confirmed = await request(id + "/confirm", {
    digest: v.digest,
    mode: "confirm",
  });
  assert.equal(confirmed.confirmation.mode, "confirmed");
  const decision = JSON.parse(
    execFileSync(process.execPath, ["src/mission.ts", "assess", v.id], {
      encoding: "utf8",
      env,
    }),
  );
  console.log(JSON.stringify(decision));
  assert.equal(decision.status, "unsupported");
} finally {
  if (child?.exitCode === null) await stop();
}
