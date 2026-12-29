import { parseInput } from "./json.ts";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { z } from "zod";
import { design, inspect } from "./workflow.ts";
import { specSchema } from "./workers.ts";
const plan = z.strictObject({
  role: z.literal("mechanical"),
  tool: z.literal("evaluate_plate"),
  thickness_mm: z.int().positive(),
  rationale: z.string().trim().min(1),
});
const json = (p: string) => parseInput(readFileSync(p, "utf8"));
const save = (p: string, data: unknown) =>
  writeFileSync(p, JSON.stringify(data, null, 2), { flag: "wx" });
export async function study(mode: string, path: string, replay?: string) {
  if (mode !== "live" && mode !== "replay")
    throw Error("Choose live or replay");
  if (mode === "live" && replay)
    throw Error("Live mode cannot accept recorded proposals");
  const spec = specSchema.parse(json(path));
  const catalog = JSON.stringify(
    json(process.env.HARDCODE_STOCK ?? "examples/stock.json"),
  );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(spec))
    .update(catalog)
    .digest("hex");
  const recording =
    mode === "replay"
      ? z
          .strictObject({
            fingerprint: z.string(),
            proposals: z.array(plan).min(1),
          })
          .parse(json(replay!))
      : undefined;
  if (recording && recording.fingerprint !== fingerprint)
    throw Error("Replay inputs changed");
  const script = recording?.proposals;
  const folder = resolve(
    process.env.HARDCODE_RUNS ?? "runs",
    "sessions",
    randomUUID(),
  );
  mkdirSync(folder, { recursive: true });
  const schema = join(folder, "schema.json");
  save(schema, z.toJSONSchema(plan));
  const choices = new Set(spec.thicknesses_mm);
  const receipts: unknown[] = [];
  const proposals: z.infer<typeof plan>[] = [];
  save(join(folder, "spec.json"), spec);
  console.error("Session " + folder);
  let status = "exhausted";
  while (choices.size) {
    const seq = receipts.length + 1;
    const input = { spec, remaining: [...choices], receipts };
    const prompt =
      "You are a mechanical design planner. Do not use shell, files, web or other tools. Return one JSON proposal to call evaluate_plate. Test minimum thickness first. After feedback choose the thinnest untested option predicted to meet the deflection and stress limits using inverse cubic and inverse square thickness scaling respectively. Check price and stock through the worker and revise if unavailable. Briefly explain the next experiment. Data: " +
      JSON.stringify(input);
    const raw = join(folder, seq + ".json");
    save(join(folder, seq + "-request.json"), { mode, input });
    if (script) {
      save(raw, plan.parse(script[seq - 1]));
    } else {
      const result = spawnSync(
        "codex",
        [
          "exec",
          "--ignore-user-config",
          "--ephemeral",
          "--sandbox",
          "read-only",
          "--web-search",
          "disabled",
          "--output-schema",
          schema,
          "-o",
          raw,
          "-",
        ],
        { encoding: "utf8", input: prompt, windowsHide: true, timeout: 240000 },
      );
      if (result.error || result.status !== 0)
        throw Error(
          "Live proposal failed " +
            (result.error?.message ?? result.stderr.slice(-600)),
        );
    }
    const proposal = plan.parse(json(raw));
    if (!choices.delete(proposal.thickness_mm))
      throw Error("Unexpected or duplicate thickness");
    proposals.push(proposal);
    const run = await design(
      {
        spec: { ...spec, thicknesses_mm: [proposal.thickness_mm] },
        cad: "freecad",
        inventory: "catalog",
      },
      catalog,
    );
    const checked = inspect(run.id);
    if (!["exhausted", "awaiting_review"].includes(checked.status))
      throw Error("Invalid worker evidence");
    const receipt = {
      mode,
      provider: script ? "recording" : "codex",
      catalog: "fixture",
      proposal,
      inputSha256: createHash("sha256").update(prompt).digest("hex"),
      runId: run.id,
      status: checked.status,
      result: checked.attempts[0],
    };
    receipts.push(receipt);
    save(join(folder, seq + "-receipt.json"), receipt);
    if (checked.status === "awaiting_review") {
      status = checked.status;
      break;
    }
  }
  if (script && proposals.length !== script.length)
    throw Error("Replay diverged");
  save(join(folder, "proposals.json"), { fingerprint, proposals });
  const summary = { mode, status, folder, receipts };
  save(join(folder, "summary.json"), summary);
  return summary;
}
if (import.meta.main)
  console.log(
    JSON.stringify(
      await study(process.argv[2], process.argv[3], process.argv[4]),
    ),
  );
