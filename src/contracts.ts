import { parseInput } from "./json.ts";
import { z } from "zod";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,95}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().regex(/\S/);
const revision = z.int().positive();
const base = { id, source: text };
const quantity = z.strictObject({
  value: z.number(),
  tolerance: z.number().nonnegative(),
  unit: z.enum(["kg", "g", "m", "mm", "km", "s", "h", "Wh", "W", "N", "MPa"]),
});
const units = {
  mass: ["kg", "g"],
  length: ["m", "mm", "km"],
  duration: ["s", "h"],
  energy: ["Wh"],
  power: ["W"],
  force: ["N"],
  stress: ["MPa"],
} as const;
const requirement = z.strictObject({
  ...base,
  dimension: z.enum(Object.keys(units) as (keyof typeof units)[]),
  limit: quantity,
  op: z.enum(["<=", ">=", "="]),
  method: text,
});
const ids = z.array(id).min(1);
const schema = z.strictObject({
  version: z.literal(1),
  project: z.strictObject({ ...base, revision, briefSha256: digest }),
  requirements: z.array(requirement).min(1),
  scenarios: z.array(z.strictObject({ ...base, requirements: ids })).min(1),
  parts: z.array(z.strictObject({ ...base, mass: quantity })),
  interfaces: z.array(
    z.strictObject({ ...base, from: id, to: id, kind: text }),
  ),
  candidates: z.array(
    z.strictObject({ ...base, revision, parts: ids, scenario: id }),
  ),
  jobs: z.array(
    z.strictObject({
      ...base,
      candidate: id,
      inputSha256: digest,
      operation: id,
    }),
  ),
  evidence: z.array(
    z.strictObject({
      ...base,
      job: id,
      requirement: id,
      sha256: digest,
      mode: z.enum(["fixture", "replay", "live"]),
    }),
  ),
  findings: z.array(z.strictObject({ ...base, evidence: id, reason: text })),
  releases: z.array(
    z.strictObject({
      ...base,
      candidate: id,
      evidence: ids,
      status: z.enum(["study", "review"]),
    }),
  ),
});
export function validate(input: unknown) {
  const data = schema.parse(input);
  const seen = new Set<string>();
  for (const row of [
    data.project,
    ...data.requirements,
    ...data.scenarios,
    ...data.parts,
    ...data.interfaces,
    ...data.candidates,
    ...data.jobs,
    ...data.evidence,
    ...data.findings,
    ...data.releases,
  ]) {
    if (!/[\p{L}\p{N}]/u.test(row.source) || /\p{Cc}/u.test(row.source))
      throw Error("Missing source for " + row.id);
    if (seen.has(row.id)) throw Error("duplicate ID " + row.id);
    seen.add(row.id);
  }
  function get<T extends { id: string }>(rows: T[], key: string) {
    const row = rows.find((x) => x.id === key);
    if (!row) throw Error("unresolved reference " + key);
    return row;
  }
  function refs<T extends { id: string }>(rows: T[], keys: string[]) {
    if (new Set(keys).size !== keys.length) throw Error("duplicate reference");
    return keys.map((key) => get(rows, key));
  }
  for (const r of data.requirements)
    if (!(units[r.dimension] as readonly string[]).includes(r.limit.unit))
      throw Error("dimension mismatch " + r.id);
  for (const p of data.parts)
    if (!["kg", "g"].includes(p.mass.unit) || p.mass.value <= p.mass.tolerance)
      throw Error("invalid mass " + p.id);
  for (const s of data.scenarios) refs(data.requirements, s.requirements);
  for (const i of data.interfaces) refs(data.parts, [i.from, i.to]);
  for (const c of data.candidates) {
    refs(data.parts, c.parts);
    get(data.scenarios, c.scenario);
  }
  for (const j of data.jobs) get(data.candidates, j.candidate);
  for (const e of data.evidence) {
    const c = get(data.candidates, get(data.jobs, e.job).candidate);
    if (!get(data.scenarios, c.scenario).requirements.includes(e.requirement))
      throw Error("wrong scenario");
  }
  for (const f of data.findings) get(data.evidence, f.evidence);
  for (const r of data.releases) {
    get(data.candidates, r.candidate);
    for (const e of refs(data.evidence, r.evidence))
      if (get(data.jobs, e.job).candidate !== r.candidate)
        throw Error("mixed revisions");
  }
  return data;
}
export function roundtrip(path: string) {
  const data = validate(parseInput(readFileSync(path, "utf8")));
  const result = spawnSync(
    resolve(
      process.platform === "win32"
        ? ".venv/Scripts/python.exe"
        : ".venv/bin/python",
    ),
    ["-m", "hardcode.contracts"],
    {
      input: JSON.stringify({ schema: z.toJSONSchema(schema), data }),
      encoding: "utf8",
      timeout: 120000,
    },
  );
  if (result.error || result.status !== 0)
    throw Error(result.error?.message ?? result.stderr);
  const out = validate(JSON.parse(result.stdout));
  if (JSON.stringify(out) !== JSON.stringify(data))
    throw Error("contract changed in transit");
  return out;
}
