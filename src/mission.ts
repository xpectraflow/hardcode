import { parseInput } from "./json.ts";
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
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  cpSync,
  readdirSync,
  statSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { spawnSync } from "node:child_process";
const root = resolve(process.env.HARDCODE_RUNS ?? "runs");
const store = intakeStore(root);
const read = (p: string) => parseInput(readFileSync(p, "utf8"));
const save = (p: string, data: unknown) =>
  writeFileSync(p, JSON.stringify(data, null, 2), { flag: "wx" });
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const answers = read("examples/mission/answers.json");
const syntheticBrief = "Synthetic test only: 0.2 kg payload, 15 minutes, 3 km";
export async function fixture() {
  let v = await store.create(syntheticBrief);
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
  if (v.project) {
    const confirmed =
      v.confirmation?.mode === "confirmed" &&
      !v.blockers.length &&
      !v.conflicts.length;
    return {
      status: confirmed ? "unsupported" : "blocked",
      project: v.project.kind,
      questions: v.questions,
      blockers: v.blockers,
      conflicts: v.conflicts,
      reason: confirmed
        ? v.project.scope
        : "Resolve the required inputs and confirm this revision. " +
          v.project.scope,
      exportCommand: "node src/intake.ts export " + v.id,
    };
  }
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
    pin = value("shipPin"),
    assemblyCity = value("assemblyCity");
  const routes: Record<string, string> = {
    Bengaluru: "560001",
    Delhi: "110001",
  };
  const outsideFixture = v.cards
    .filter((c) => c.value !== null && !Object.hasOwn(answers, c.field))
    .map((c) => c.field);
  const supported =
    v.rawBrief === syntheticBrief &&
    !v.attachments.length &&
    !outsideFixture.length &&
    hover &&
    value("platform") === "compare" &&
    value("routeBasis") === "total route" &&
    value("concurrency") === "same-trip" &&
    typeof city === "string" &&
    Object.hasOwn(routes, city) &&
    routes[city] === pin &&
    typeof assemblyCity === "string" &&
    Object.hasOwn(routes, assemblyCity) &&
    exact("payloadMass") === 0.2 &&
    exact("duration") === 0.25 &&
    exact("routeDistance") === 3 &&
    Object.keys(answers)
      .filter(
        (k) =>
          ![
            "shipCity",
            "shipPin",
            "assemblyCity",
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
    outsideFixture,
    city,
    assemblyCity,
    reason:
      "Only the nominal synthetic imaging fixture can run. No calibrated platform or flight evidence.",
  };
}
function call(exe: string, args: string[], allowed = [0]) {
  const r = spawnSync(exe, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 600000,
    maxBuffer: 10_000_000,
  });
  if (r.error || r.status === null || !allowed.includes(r.status))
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
async function withSnapshot<T>(fn: (dir: string) => Promise<T>) {
  const dir = mkdtempSync(join(root, ".check-"));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
async function refresh(folder: string, digest: string, dir: string) {
  const index = read(join(folder, "published.json"));
  const issues = await inspectStudy(folder, dir);
  if (issues.changed.length !== 1 || issues.changed[0] !== "brief")
    throw Error(
      "Refresh requires intact published evidence and a brief change",
    );
  const prior = join(dir, "verified/study");
  const previous: IntakeView = read(join(prior, "brief.json"));
  const current = await store.show(index.id);
  const edits = current.answers.filter((a) => a.revision > previous.revision);
  if (
    previous.digest !== index.digest ||
    previous.id !== current.id ||
    current.digest !== digest ||
    !edits.length ||
    edits.some(
      (a) => !["shipCity", "shipPin", "assemblyCity"].includes(a.field),
    )
  )
    throw Error(
      "Refresh requires only destination or assembly changes and intact source evidence",
    );
  const original = read(join(prior, "summary.json"));
  const plateFingerprint = createHash("sha256")
    .update(JSON.stringify(read(join(prior, "planning/spec.json"))))
    .update(
      JSON.stringify(read(process.env.HARDCODE_STOCK ?? "examples/stock.json")),
    )
    .digest("hex");
  if (
    read(join(prior, "planning/proposals.json")).fingerprint !==
    plateFingerprint
  )
    throw Error("Plate catalog or specification changed");
  return run(index.id, digest, original.mode, { prior, zip: index.zip });
}
async function run(
  id: string,
  digest: string,
  mode: string,
  reuse?: { prior: string; zip: string },
) {
  const v = await store.show(id),
    decision = assess(v);
  if (
    v.digest !== digest ||
    decision.status !== "fixture-only" ||
    !decision.city ||
    !decision.assemblyCity ||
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
      const source = record("budget-input.json", input);
      const inputSha256 = hash(source);
      const result = JSON.parse(py("trade", source));
      result.inputSha256 = inputSha256;
      if (!result.preferred) throw Error("No converged budget");
      return result;
    });
    const selected = trade.candidates.find(
      (c: { id: string }) => c.id === trade.preferred,
    );
    const simulation = await task("simulation", ["budget"], () => {
      const input = read("examples/physics/coupon.json");
      input.phases = selected.phases;
      if (reuse) {
        if (
          !isDeepStrictEqual(
            read(join(reuse.prior, "simulation-input.json")),
            input,
          )
        )
          throw Error("Simulation inputs changed");
        record("simulation-input.json", input);
        cpSync(join(reuse.prior, "simulation"), path("simulation"), {
          recursive: true,
        });
        return read(path("simulation/result.json"));
      }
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
      if (reuse) {
        if (
          !isDeepStrictEqual(
            read(join(reuse.prior, "assembly/spec.json")),
            read("examples/assembly/fixture.json"),
          )
        )
          throw Error("Assembly inputs changed");
        cpSync(join(reuse.prior, "assembly"), path("assembly"), {
          recursive: true,
        });
      } else py("assembly", "examples/assembly/fixture.json", path("assembly"));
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
    const sourcing = await task("sourcing", [], () => {
      const sources = [
        "manufacturer-snapshot",
        "fixture-offers",
        "fixture-request",
      ].map((name) => name + ".json");
      for (const name of sources)
        copyFileSync(join("examples/sourcing", name), path(name));
      const inputSha256 = Object.fromEntries(
        sources.map((name) => [name, hash(path(name))]),
      );
      const comparison = JSON.parse(
        call(process.execPath, [
          "src/sourcing.ts",
          "compare",
          ...sources.map(path),
        ]),
      );

      const selected = comparison.cities.find(
        (c: { destination: { city: string } }) =>
          c.destination.city === decision.city,
      );
      if (!selected) throw Error("Missing destination comparison");
      return {
        selected,
        inputSha256,
        destination: decision.city,
        comparison,
        scope: "Fixture price comparison, physical fit unknown",
      };
    });
    const manufacturing = await task(
      "manufacturing",
      ["assembly", "sourcing"],
      () => {
        const report = JSON.parse(
          call(
            resolve(".venv/Scripts/python.exe"),
            [
              "-m",
              "hardcode.factory",
              path("assembly"),
              path("manufacturing"),
              "--city",
              String(decision.assemblyCity),
            ],
            [0, 1],
          ),
        );
        if (
          !report.packet ||
          Boolean(report.rfq) !== (report.status === "shortlisted") ||
          !["shortlisted", "gaps"].includes(report.status)
        )
          throw Error("Manufacturing evidence incomplete");
        return report;
      },
    );
    const pilot = await task("plate", [], () =>
      reuse
        ? read(join(reuse.prior, "plate-receipt.json"))
        : study(
            mode,
            "examples/shelf.json",
            mode === "replay" ? "examples/agent/recording.json" : undefined,
          ),
    );
    if (pilot.status !== "awaiting_review") throw Error("No feasible plate");
    if (reuse) {
      if (
        !isDeepStrictEqual(
          read(join(reuse.prior, "planning/spec.json")),
          read("examples/shelf.json"),
        )
      )
        throw Error("Plate inputs changed");
      for (const name of ["planning", "trials"])
        cpSync(join(reuse.prior, name), path(name), { recursive: true });
    } else {
      cpSync(pilot.folder, path("planning"), { recursive: true });
      for (const [i, item] of pilot.receipts.entries()) {
        const receipt = item as { runId: string };
        cpSync(join(root, receipt.runId), path("trials/" + (i + 1)), {
          recursive: true,
        });
      }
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
      manufacturing: manufacturing.status,
      fixtureOffers: sourcing.selected.cheapestOfferIds,
      reused: reuse
        ? {
            sourceZipSha256: reuse.zip,
            artifacts: ["assembly", "simulation", "planning", "trials"],
            newModelCalls: 0,
          }
        : null,
      assemblyCity: decision.assemblyCity,
      shipCity: decision.city,
      plate: pilot.status,
      gaps: [
        "Uncalibrated mission and environment",
        "No validated vehicle, imaging stability or flight tests",
        "Assembly, coupon and shelf are separate benchmarks",
        "No live offers or component fit confirmation",
        manufacturing.rfq
          ? "No supplier confirmation. RFQ is unsent"
          : "No compatible supplier. No RFQ generated",
        "Missing system interfaces, wiring, CG, assembly instructions, physical inspection and test results",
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
async function inspectStudy(folder: string, dir: string) {
  const index = read(join(folder, "published.json"));
  const v = await store.show(index.id);
  const baseline = v.confirmations.find((c) => c.digest === index.digest);
  if (!baseline) throw Error("Published brief confirmation not found");
  const current = existsSync(join(folder, "study"))
    ? hashes(join(folder, "study"))
    : {};
  const zip = join(dir, "snapshot.zip");
  let archived: Record<string, string> | undefined;
  try {
    copyFileSync(join(folder, "study.zip"), zip);
    if (hash(zip) === index.zip) {
      py("verify_release", zip, "--extract", join(dir, "verified"));
      const branch = join(dir, "verified/study");
      const brief = read(join(branch, "brief.json"));
      if (brief.id === index.id && brief.digest === index.digest)
        archived = hashes(branch);
    }
  } catch {
    /* Missing, corrupt or unverifiable archives are stale. */
  }

  const changed = [
    ...new Set([
      ...Object.keys(index.files),
      ...Object.keys(current),
      ...Object.keys(archived ?? {}),
    ]),
  ].filter(
    (f) =>
      current[f] !== index.files[f] || (archived && archived[f] !== current[f]),
  );
  if (v.digest !== index.digest || v.confirmation?.mode !== "confirmed")
    changed.push("brief");
  if (!archived) changed.push("study.zip");
  return {
    status: changed.length ? "stale" : "study_only",
    changed,
    impacts: [
      ...new Set(
        v.answers
          .filter((a) => a.revision > baseline.revision)
          .flatMap((a) => a.invalidated),
      ),
    ],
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
  else if (cmd === "refresh")
    console.log(
      JSON.stringify(
        await withSnapshot((dir) => refresh(id, process.argv[4], dir)),
      ),
    );
  else if (cmd === "inspect") {
    const result = await withSnapshot((dir) => inspectStudy(id, dir));
    if (result.changed.length) process.exitCode = 2;
    console.log(JSON.stringify(result));
  } else throw Error("Expected fixture, assess, run, refresh or inspect");
}
