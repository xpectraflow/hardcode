import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { matchedDecision } from "./review.ts";
import { z } from "zod";
import { worker, designSchema, results } from "./workers.ts";

const root = resolve(process.env.HARDCODE_RUNS ?? "runs");
export const runId = z.string().regex(/^[a-f0-9]{32}$/);
export const directory = (id: string) => join(root, runId.parse(id));
const digest = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
function write(path: string, value: unknown) {
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}
type Design = z.output<typeof designSchema>;
type Attempt = {
  revision: number;
  sku: string;
  checks: Record<string, boolean>;
  step_sha256: string;
  analysis?: z.output<typeof results.analysis> & { step_sha256: string };
  bom?: {
    sku: string;
    quantity: number;
    stock: z.output<typeof results.inventory>;
    step_sha256: string;
  };
};
type State = {
  objective?: "lightest";
  id: string;
  status: string;
  cad: string;
  solver: string;
  inventory: string;
  attempts: Attempt[];
  hashes?: Record<string, string>;
  error?: string;
};

function requirements(s: Design["spec"]) {
  const checks = {
    DEFLECTION:
      "Tip deflection shall be at most " + s.max_deflection_mm + " mm.",
    STRESS:
      "Root bending stress shall be at most " + s.max_stress_mpa + " MPa.",
    PRICE: "Unit cost shall be at most " + s.max_price_usd + " USD.",
    STOCK: "At least one unit shall be available.",
  };
  return (
    "[DOCUMENT]\nTITLE: Shelf requirements\n" +
    Object.entries(checks)
      .map(
        ([id, text]) =>
          "\n[REQUIREMENT]\nUID: SHELF-" + id + "\nSTATEMENT: " + text + "\n",
      )
      .join("")
  );
}
export async function design(
  { spec, cad, inventory, lightest }: Design,
  catalogSnapshot?: string,
) {
  const id = randomUUID().replaceAll("-", ""),
    run = directory(id);
  mkdirSync(run, { recursive: true });
  const event = (
    from: string,
    to: string | string[],
    action: string,
    data: object,
  ) =>
    appendFileSync(
      join(run, "events.jsonl"),
      JSON.stringify({ time: new Date(), from, to, action, ...data }) + "\n",
    );
  if (lightest) {
    spec = {
      ...spec,
      thicknesses_mm: [...spec.thicknesses_mm].sort((a, b) => a - b),
    };
  }
  const state: State = {
    ...(lightest ? { objective: "lightest" } : {}),
    id,
    status: "running",
    cad,
    solver: "beam",
    inventory: inventory === "catalog" ? "Catalog" : "Odoo",
    attempts: [],
  };
  const save = () => write(join(run, "state.json"), state);
  save();
  try {
    write(join(run, "spec.json"), spec);
    writeFileSync(join(run, "requirements.sdoc"), requirements(spec));
    const hashes: Record<string, string> = {};
    for (const file of ["spec.json", "requirements.sdoc"])
      hashes[file] = digest(join(run, file));
    let feedback: string[] = [];
    for (const thickness of new Set(spec.thicknesses_mm)) {
      const revision = state.attempts.length + 1,
        folder = join(run, "rev-" + revision);
      mkdirSync(folder);
      const plate = { length: spec.length_mm, width: spec.width_mm, thickness };
      const sku = ["AL-" + plate.length, plate.width, thickness].join("x");
      event("systems", "cad", "design", { revision, feedback, sku });
      write(join(folder, "plate.json"), plate);
      const geometry = await worker("cad", plate, { folder, cad });
      const step_sha256 = digest(join(folder, "plate.step"));
      write(join(folder, "geometry.json"), { ...geometry, step_sha256 });
      event("cad", ["analysis", "procurement"], "evaluate", {
        revision,
        step_sha256,
      });
      const [analysis, stock] = await Promise.all([
        worker("analysis", plate, { load: spec.tip_load_n }),
        worker("inventory", plate, { inventory, catalogSnapshot }),
      ]);
      write(join(folder, "analysis.json"), { ...analysis, step_sha256 });
      write(join(folder, "bom.json"), { sku, quantity: 1, stock, step_sha256 });
      // Freeze each revision before starting the next one.
      for (const file of readdirSync(folder, { withFileTypes: true })) {
        if (file.isFile())
          hashes[`rev-${revision}/${file.name}`] = digest(
            join(folder, file.name),
          );
      }
      if (hashes[`rev-${revision}/plate.step`] !== step_sha256)
        throw Error("STEP changed during evaluation");
      const checks = {
        "SHELF-DEFLECTION": analysis.deflection_mm <= spec.max_deflection_mm,
        "SHELF-STRESS": analysis.stress_mpa <= spec.max_stress_mpa,
        "SHELF-PRICE": stock !== null && stock.price_usd <= spec.max_price_usd,
        "SHELF-STOCK": stock !== null && stock.available >= 1,
      };
      feedback = Object.entries(checks)
        .filter(([, ok]) => !ok)
        .map(([k]) => k);
      const record = { revision, sku, checks, step_sha256 };
      state.attempts.push(record);
      event(
        "verification",
        "systems",
        feedback.length ? "rework" : "review",
        record,
      );
      save();
      if (!feedback.length) break;
    }
    state.hashes = hashes;
    state.status = feedback.length ? "exhausted" : "awaiting_review";
    return state;
  } catch (error) {
    state.status = "failed";
    state.error = String(error);
    event("systems", "operator", "failed", { error: state.error });
    throw error;
  } finally {
    save();
  }
}

export function inspect(id: string) {
  const run = directory(id);
  const bytes = readFileSync(join(run, "state.json"));
  const stateHash = createHash("sha256").update(bytes).digest("hex");
  const { hashes = {}, ...state } = JSON.parse(bytes.toString("utf8")) as State;
  const changed: string[] = [];
  for (const [key, sha] of Object.entries(hashes)) {
    const file = key.replaceAll("\\", "/");
    if (!existsSync(join(run, file)) || digest(join(run, file)) !== sha)
      changed.push(file);
  }
  if (changed.length) state.status = "stale";
  for (const attempt of state.attempts) {
    for (const name of ["analysis", "bom"] as const) {
      const file = "rev-" + attempt.revision + "/" + name + ".json";
      if (!changed.includes(file)) attempt[name] = read(join(run, file));
    }
  }
  const decision = join(run, "decision.json");
  if (state.status === "awaiting_review" && existsSync(decision)) {
    const match = matchedDecision(
      read(decision),
      id,
      state.attempts.at(-1)?.revision,
      stateHash,
    );
    if (match) Object.assign(state, match);
    else {
      changed.push("decision.json");
      state.status = "stale";
    }
  }
  const log = join(run, "events.jsonl");
  const events = existsSync(log)
    ? readFileSync(log, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
  return { ...state, changed, events, stateHash };
}
export function review(id: string, status: string, reason: string) {
  if (!["accepted", "rejected"].includes(status) || !reason?.trim())
    throw Error("Provide a decision and reason");
  const state = inspect(id);
  if (state.status !== "awaiting_review")
    throw Error("Cannot review " + state.status + " run");
  const decision = {
    run_id: id,
    state_sha256: state.stateHash,
    status,
    reason,
    revision: state.attempts.at(-1)!.revision,
  };
  const path = join(directory(id), "decision.json"),
    tmp = path + "." + randomUUID();
  // Publish a complete decision atomically. A competing reviewer cannot overwrite it.
  write(tmp, decision);
  try {
    linkSync(tmp, path);
  } finally {
    rmSync(tmp);
  }
  return decision;
}
