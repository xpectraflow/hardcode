import {
  intakeStore,
  renderStrictDoc,
  type IntakeView,
  type IntakeField,
} from "./intake.ts";
import { study } from "./agent.ts";
import { JobStore } from "./jobs.ts";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  cpSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
const root = resolve(process.env.HARDCODE_RUNS ?? "runs");
const store = intakeStore(root);
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const save = (p: string, data: unknown) =>
  writeFileSync(p, JSON.stringify(data, null, 2), { flag: "wx" });
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const answers = read("examples/mission/answers.json");
export async function fixture() {
  let v = await store.create(
    "Synthetic test only: 0.2 kg payload, 15 minutes, 3 km",
  );
  for (const [key, value] of Object.entries(answers))
    v = await store.answer(v.id, key as IntakeField, String(value), v.digest);
  return {
    id: v.id,
    digest: v.digest,
    blockers: v.blockers,
    questions: v.questions,
    confirmation: v.confirmation,
  };
}
function assess(v: IntakeView) {
  if (
    v.confirmation?.mode !== "confirmed" ||
    v.blockers.length ||
    v.conflicts.length
  )
    return {
      status: "blocked",
      questions: v.questions,
      blockers: v.blockers,
      conflicts: v.conflicts,
      reason: "Resolve blockers and explicitly confirm the current digest.",
    };
  const value = (key: string) => v.cards.find((c) => c.field === key)?.value;
  const hover = value("imagingMode") === "stationary";
  const concepts = hover
    ? {
        fixedWing: "Excluded for stationary observation without loiter radius",
        multirotor: "Eligible for preliminary hover screening",
        hybrid: "Requires a transition model",
      }
    : {
        fixedWing: "Further coverage study required",
        multirotor: "Further coverage study required",
      };
  const exact = (key: string) => {
    const val = value(key);
    return val && typeof val !== "string" && val.min === val.max
      ? val.min
      : undefined;
  };
  const city = value("shipCity"),
    pin = value("shipPin");
  const routes: Record<string, string> = {
    Bengaluru: "560001",
    Delhi: "110001",
  };
  const supported =
    hover &&
    value("platform") === "compare" &&
    value("routeBasis") === "total route" &&
    value("concurrency") === "same-trip" &&
    typeof city === "string" &&
    Object.hasOwn(routes, city) &&
    routes[city] === pin &&
    exact("payloadMass") === 0.2 &&
    exact("duration") === 0.25 &&
    exact("routeDistance") === 3 &&
    Object.keys(answers)
      .filter(
        (k) =>
          ![
            "shipCity",
            "shipPin",
            "payloadMass",
            "routeDistance",
            "duration",
            "siteElevation",
            "operatingHeight",
          ].includes(k),
      )
      .every((k) => value(k) === answers[k]) &&
    exact("siteElevation") === 100 &&
    exact("operatingHeight") === 15;
  return {
    status: supported ? "fixture-only" : "unsupported",
    concepts,
    city,
    reason:
      "Only the nominal synthetic imaging fixture can run. No calibrated platform or flight evidence.",
  };
}
function call(exe: string, args: string[]) {
  const r = spawnSync(exe, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 600000,
    maxBuffer: 10_000_000,
  });
  if (r.error || r.status !== 0)
    throw Error(
      args.join(" ") + " failed " + (r.error?.message ?? r.stderr.slice(-1200)),
    );
  return r.stdout;
}
const py = (module: string, ...args: string[]) =>
  call(resolve(".venv/Scripts/python.exe"), [
    "-m",
    "hardcode." + module,
    ...args,
  ]);
function hashes(folder: string) {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((n) => statSync(join(folder, n)).isFile())
      .map((n) => [n.replaceAll("\\", "/"), hash(join(folder, n))]),
  );
}
async function run(id: string, digest: string, mode: string) {
  const v = await store.show(id),
    decision = assess(v);
  if (
    v.digest !== digest ||
    decision.status !== "fixture-only" ||
    !decision.city ||
    !["live", "replay"].includes(mode)
  )
    throw Error(
      "Study requires current confirmed fixture, digest and live or replay mode",
    );
  const folder = join(root, "studies", randomUUID());
  const data = join(folder, "study");
  mkdirSync(data, { recursive: true });
  console.error("Study " + folder);
  const db = new JobStore(join(folder, "queue"));
  const path = (name: string) => join(data, name);
  const record = (name: string, obj: unknown) => {
    save(path(name), obj);
    return path(name);
  };
  db.setEvidence("brief", record("brief.json", v));
  record("screen.json", decision);
  writeFileSync(path("requirements.sdoc"), renderStrictDoc(v));
  async function task<T>(
    id: string,
    deps: string[],
    run: () => T | Promise<T>,
  ) {
    db.enqueue({
      id,
      project: v.id,
      briefRevision: v.digest,
      dependencies: deps,
      evidence: ["brief"],
      allowedTools: [id],
      role: id,
    });
    const lease = db.claim(3600000);
    if (!lease || lease.job.id !== id) throw Error("Unexpected job order");
    try {
      const output = await run();
      const result = record(id + "-receipt.json", output);
      if (!db.complete(lease.attempt, { files: { result } }).current)
        throw Error("Superseded " + id);
      return output;
    } catch (e) {
      db.fail(lease.attempt, String(e));
      throw e;
    }
  }
  try {
    const trade = await task("budget", [], () => {
      const input = read("examples/trade/case.json");
      const result = JSON.parse(
        py("trade", record("budget-input.json", input)),
      );
      if (!result.preferred) throw Error("No converged budget");
      return result;
    });
    const selected = trade.candidates.find(
      (c: { id: string }) => c.id === trade.preferred,
    );
    const simulation = await task("simulation", ["budget"], () => {
      const input = read("examples/physics/coupon.json");
      input.phases = selected.phases;
      const out = path("simulation");
      py("physics", record("simulation-input.json", input), out);
      const r = read(join(out, "result.json"));
      if (
        r.status !== "pass" ||
        Math.abs(r.energyWh - selected.energyWh) > 1e-8
      )
        throw Error("Mission integration disagreement");
      return r;
    });
    const assembly = await task("assembly", [], () => {
      py("assembly", "examples/assembly/fixture.json", path("assembly"));
      const report = read(path("assembly/report.json"));
      if (report.status !== "pass") throw Error("Geometry checks");
      return report;
    });
    await task("verification", ["simulation", "assembly"], () => {
      const {
        parts,
        requiredIds,
        phases,
        capacityWh,
        massKg,
        energyWh,
        passed,
      } = selected;
      copyFileSync(path("assembly/parts/mount.step"), path("plate.step"));
      record("case.json", {
        parts,
        requiredIds,
        phases,
        capacityWh,
        massKg,
        energyWh,
        passed,
        stepSha256: hash(path("plate.step")),
      });
      const check = JSON.parse(py("oracle", data));
      if (!check.passed) throw Error("Independent energy verification failed");
      return check;
    });
    await task("sourcing", [], () => {
      const sources = [
        "manufacturer-snapshot",
        "fixture-offers",
        "fixture-request",
      ].map((name) => "examples/sourcing/" + name + ".json");
      const comparison = JSON.parse(
        call(process.execPath, ["src/sourcing.ts", "compare", ...sources]),
      );
      for (const source of sources)
        copyFileSync(source, path(source.split("/").at(-1)!));
      return {
        destination: decision.city,
        comparison,
        scope: "Fixture price comparison, physical fit unknown",
      };
    });
    const pilot = await task("plate", [], () =>
      study(
        mode,
        "examples/shelf.json",
        mode === "replay" ? "examples/agent/recording.json" : undefined,
      ),
    );
    if (pilot.status !== "awaiting_review") throw Error("No feasible plate");
    cpSync(pilot.folder, path("planning"), { recursive: true });
    for (const [i, item] of pilot.receipts.entries()) {
      const receipt = item as { runId: string };
      cpSync(join(root, receipt.runId), path("trials/" + (i + 1)), {
        recursive: true,
      });
    }
    const last = path("trials/" + pilot.receipts.length);
    const summary = {
      scope: "Synthetic component studies only",
      status: "study_only",
      brief: v.digest,
      mode,
      preferred: trade.preferred,
      energyWh: simulation.energyWh,
      assembly: assembly.status,
      plate: pilot.status,
      gaps: [
        "Uncalibrated mission and environment",
        "No validated vehicle, imaging stability or flight tests",
        "Assembly, coupon and shelf are separate benchmarks",
        "No live offers or component fit confirmation",
        "Not approved for manufacture",
      ],
    };
    record("summary.json", summary);
    const check = await store.show(id);
    if (check.digest !== digest || check.confirmation?.mode !== "confirmed")
      throw Error("Confirmation changed");
    const zip = join(folder, "study.zip");
    py("release", last, zip, data);
    py("verify_release", zip);
    save(join(folder, "published.json"), {
      id,
      digest,
      files: hashes(data),
      zip: hash(zip),
    });
    return { ...summary, folder, zip };
  } finally {
    db.close();
  }
}
async function inspectStudy(folder: string) {
  const index = read(join(folder, "published.json"));
  const v = await store.show(index.id);
  const current = hashes(join(folder, "study"));
  const changed = Object.keys(index.files).filter(
    (f) => current[f] !== index.files[f],
  );
  if (v.digest !== index.digest || v.confirmation?.mode !== "confirmed")
    changed.push("brief");
  if (hash(join(folder, "study.zip")) !== index.zip) changed.push("study.zip");
  if (changed.length) process.exitCode = 2;
  return {
    status: changed.length ? "stale" : "study_only",
    changed,
    impacts: v.changePreview.invalidatedSinceLastReview,
  };
}
if (import.meta.main) {
  const [cmd, id] = process.argv.slice(2);
  if (cmd === "fixture") console.log(JSON.stringify(await fixture()));
  else if (cmd === "assess")
    console.log(JSON.stringify(assess(await store.show(id))));
  else if (cmd === "run")
    console.log(
      JSON.stringify(await run(id, process.argv[4], process.argv[5])),
    );
  else if (cmd === "inspect")
    console.log(JSON.stringify(await inspectStudy(id)));
  else throw Error("Expected fixture, assess, run or inspect");
}
