import { catalogue, example, runStudy, inspect } from "./studies.ts";
import { matchedDecision } from "./review.ts";
import { createHash } from "node:crypto";
import { lstat, open, readFile, readdir, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const assets = new URL("../studio/", import.meta.url);
const runId = /^[a-f0-9]{32}$/;
const intakeId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;
const revisionName = /^rev-([1-9][0-9]{0,5})$/;
const rootFiles = [
  "state.json",
  "spec.json",
  "requirements.sdoc",
  "events.jsonl",
  "decision.json",
];
const revisionFiles = [
  "plate.json",
  "analysis.json",
  "bom.json",
  "geometry.json",
  "inspection.json",
  "plate.step",
  "preview.stl",
  "plate.FCStd",
  "freecad.log",
];
const staticFiles = new Map([
  ["/", ["index.html", "text/html"]],
  ["/studies.html", ["studies.html", "text/html"]],
  ["/studies.js", ["studies.js", "application/javascript"]],
  ["/studies.css", ["studies.css", "text/css"]],
  ["/studio.css", ["studio.css", "text/css"]],
  ["/app.js", ["app.js", "application/javascript"]],
  ["/mesh.js", ["mesh.js", "application/javascript"]],
]);

const jsonLimit = 2 * 1024 * 1024;
const artifactLimit = 25 * 1024 * 1024;
const bodyLimit = 64 * 1024;

/** Supply T04's intakeStore(root). Studio forwards input and serves T04's view unchanged. */
export interface StudioIntake {
  projectOptions?: Record<string, string>;
  exportStrictDoc?(id: string): Promise<string>;
  create(brief: string, attachments: string[], kind?: string): Promise<unknown>;
  show(id: string): Promise<unknown>;
  answer(
    id: string,
    field: string,
    answer: { value: string; attachments?: string[] },
    digest: string,
  ): Promise<unknown>;
  confirm(id: string, digest: string, explore: boolean): Promise<unknown>;
}

export interface StudioOptions {
  runs?: string;
  intake?: StudioIntake;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function label(value: unknown) {
  return typeof value === "string" ? value : null;
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function missing(error: unknown) {
  return ["ENOENT", "ENOTDIR", "ELOOP"].includes(
    (error as NodeJS.ErrnoException)?.code ?? "",
  );
}

function allowArtifact(parts: string[]) {
  return (
    (parts.length === 1 && rootFiles.includes(parts[0])) ||
    (parts.length === 2 &&
      revisionName.test(parts[0]) &&
      revisionFiles.includes(parts[1]))
  );
}

// Descend from the configured root using only allowlisted names and reject symlinks/junctions.
async function within(root: string, parts: string[], directory = false) {
  const base = await realpath(root);
  let path = base;
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    const stat = await lstat(path);
    const isDirectory = directory || index < parts.length - 1;
    if (
      stat.isSymbolicLink() ||
      (isDirectory ? !stat.isDirectory() : !stat.isFile()) ||
      (await realpath(path)) !== path
    ) {
      throw new HttpError(404, "Artifact unavailable.");
    }
  }
  return path;
}

async function artifact(
  root: string,
  id: string,
  parts: string[],
  maxBytes = artifactLimit,
) {
  try {
    const path = await within(root, [id, ...parts]);
    const file = await open(path, "r");
    try {
      const stat = await file.stat();
      if (!stat.isFile()) return null;
      if (stat.size > maxBytes)
        throw new HttpError(413, "Artifact exceeds the size limit.");
      // Read only the bounded snapshot, even if a live file grows after stat.
      const bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const result = await file.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!result.bytesRead) break;
        offset += result.bytesRead;
      }
      return {
        bytes: bytes.subarray(0, offset),
        updated: stat.mtime.toISOString(),
      };
    } finally {
      await file.close();
    }
  } catch (error) {
    if (missing(error) || (error instanceof HttpError && error.status === 404))
      return null;
    throw error;
  }
}

function parseJson(bytes: Buffer | undefined): Record<string, unknown> | null {
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value)
      ? record(value)
      : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

async function readState(root: string, id: string) {
  const file = await artifact(root, id, ["state.json"], jsonLimit);
  const state = parseJson(file?.bytes);
  return file && state?.id === id
    ? {
        state,
        updated: file.updated,
        stateHash: createHash("sha256").update(file.bytes).digest("hex"),
      }
    : null;
}

async function listRuns(root: string) {
  let names;
  try {
    names = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
  const candidates = names.filter(
    (entry) => entry.isDirectory() && runId.test(entry.name),
  );
  const runs = [];
  for (const { name: id } of candidates) {
    try {
      const { updated, status, cad, attempts } = await inspectRun(root, id);
      runs.push({ id, updated, status, cad, attempts: attempts.length });
    } catch (error) {
      if (
        !(error instanceof HttpError) &&
        !(error instanceof Error && "code" in error)
      )
        throw error;
      runs.push({
        id,
        status: "unreadable",
        updated: "",
        cad: null,
        attempts: 0,
      });
    }
  }
  return runs.sort(
    (a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id),
  );
}

const criteria = [
  {
    id: "SHELF-DEFLECTION",
    title: "Tip deflection",
    file: "analysis.json",
    key: "deflection_mm",
    limit: "max_deflection_mm",
    op: "≤",
    unit: "mm",
    method: "Elastic cantilever tip deflection under the specified tip load.",
  },
  {
    id: "SHELF-STRESS",
    title: "Root bending stress",
    file: "analysis.json",
    key: "stress_mpa",
    limit: "max_stress_mpa",
    op: "≤",
    unit: "MPa",
    method: "Elastic cantilever peak bending stress at the support.",
  },
  {
    id: "SHELF-PRICE",
    title: "Unit cost",
    file: "bom.json",
    key: "price_usd",
    limit: "max_price_usd",
    op: "≤",
    unit: "USD",
    method: "Stored inventory unit cost for the exact stock reference.",
  },
  {
    id: "SHELF-STOCK",
    title: "Available stock",
    file: "bom.json",
    key: "available",
    limit: null,
    op: "≥",
    unit: "units",
    method: "Stored inventory quantity for the exact stock reference.",
  },
] as const;

type FileInfo = {
  path: string;
  url: string;
  integrity: "verified" | "changed" | "missing" | "untracked";
  sha256: string | null;
};

async function inspectRun(root: string, id: string) {
  const saved = await readState(root, id);
  if (!saved) throw new HttpError(404, "Shelf run unavailable.");
  const { state, updated } = saved;
  const hashes = new Map(
    Object.entries(record(state.hashes)).map(([path, digest]) => [
      path.replaceAll("\\", "/"),
      digest,
    ]),
  );
  const files = new Map<string, FileInfo>();
  const documents = new Map<string, Record<string, unknown> | null>();
  const changed = new Set<string>();
  let eventsText = "";
  const revisions = new Map<number, Record<string, unknown>>();
  if (Array.isArray(state.attempts)) {
    for (const attempt of state.attempts.map(record)) {
      if (
        revisionName.test(`rev-${attempt.revision}`) &&
        typeof attempt.revision === "number"
      ) {
        revisions.set(attempt.revision, attempt);
      }
    }
  }
  const directories = await readdir(await within(root, [id], true), {
    withFileTypes: true,
  });
  for (const entry of directories) {
    const match = revisionName.exec(entry.name);
    if (entry.isDirectory() && match && !revisions.has(Number(match[1])))
      revisions.set(Number(match[1]), {});
  }

  const paths = new Set([
    ...rootFiles,
    ...[...revisions.keys()].flatMap((revision) =>
      revisionFiles.map((name) => `rev-${revision}/${name}`),
    ),
    ...[...hashes.keys()].filter((path) => allowArtifact(path.split("/"))),
  ]);
  for (const path of paths) {
    const parts = path.split("/");
    const expected = label(hashes.get(path));
    const isJson = path.endsWith(".json") && path !== "state.json";
    let file;
    try {
      file = await artifact(
        root,
        id,
        parts,
        isJson || path === "events.jsonl" ? jsonLimit : artifactLimit,
      );
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 413)) throw error;
      file = null;
    }
    if (!file && !hashes.has(path)) continue;
    const actual =
      file && expected
        ? createHash("sha256").update(file.bytes).digest("hex")
        : null;
    const integrity = !file
      ? "missing"
      : !hashes.has(path)
        ? "untracked"
        : expected && actual === expected
          ? "verified"
          : "changed";
    if (integrity === "missing" || integrity === "changed") changed.add(path);
    files.set(path, {
      path,
      url:
        `/api/runs/${id}/files/${path}` +
        (expected ? "?sha256=" + expected : ""),
      integrity,
      sha256: expected,
    });
    if (isJson) documents.set(path, parseJson(file?.bytes));
    if (path === "events.jsonl" && file)
      eventsText = file.bytes.toString("utf8");
  }

  const spec = documents.get("spec.json");
  const events = eventsText
    .split(/\r?\n/)
    .filter(Boolean)
    .flatMap((line) => {
      const row = parseJson(Buffer.from(line));
      return row ? [row] : [];
    });
  const attempts = [...revisions]
    .sort(([a], [b]) => a - b)
    .map(([revision, attempt]) => {
      const folder = `rev-${revision}`;
      const related = [...files.values()].filter((file) =>
        file.path.startsWith(folder + "/"),
      );
      const geometry = documents.get(`${folder}/geometry.json`);
      const plate = documents.get(`${folder}/plate.json`);
      const step = files.get(`${folder}/plate.step`);
      const stepSha256 = label(attempt.step_sha256);
      const checks = criteria.map((criterion) => {
        const file = files.get(`${folder}/${criterion.file}`);
        const evidence = documents.get(`${folder}/${criterion.file}`);
        const stepMismatch =
          stepSha256 !== null &&
          evidence !== null &&
          evidence !== undefined &&
          evidence.step_sha256 !== stepSha256;
        const observed = number(
          record(criterion.file === "bom.json" ? evidence?.stock : evidence)[
            criterion.key
          ],
        );
        const limit = criterion.limit ? number(spec?.[criterion.limit]) : 1;
        const savedCheck = record(attempt.checks)[criterion.id];
        const stale =
          stepMismatch ||
          [
            file,
            step,
            files.get("spec.json"),
            files.get("requirements.sdoc"),
          ].some(
            (item) =>
              item?.integrity === "changed" || item?.integrity === "missing",
          );
        const verdict = stale
          ? "stale"
          : !file || !step || !evidence || limit === null
            ? "unknown"
            : savedCheck === false
              ? "fail"
              : savedCheck === true && observed !== null
                ? "pass"
                : "unknown";
        return {
          ...criterion,
          limit,
          observed,
          verdict,
          savedVerdict:
            savedCheck === true ? "pass" : savedCheck === false ? "fail" : null,
          note: stepMismatch
            ? "The evidence refers to a different STEP digest."
            : stale
              ? "A required artifact is missing or differs from the recorded hash."
              : verdict === "unknown"
                ? "No complete result was recorded for this criterion."
                : observed === null
                  ? "The inventory returned no stock item. No numeric observation was recorded."
                  : null,
          evidence: [
            file,
            step,
            files.get("spec.json"),
            files.get("requirements.sdoc"),
          ].filter(Boolean),
        };
      });
      const preview = related.find(
        (file) =>
          file.path.endsWith("/preview.stl") &&
          (file.integrity === "verified" || file.integrity === "untracked"),
      );
      return {
        revision,
        sku: label(attempt.sku),
        plate,
        geometry,
        stepSha256,
        checks,
        preview,
        files: related,
      };
    });
  const decision = matchedDecision(
    documents.get("decision.json"),
    id,
    attempts.at(-1)?.revision,
    saved.stateHash,
  );
  if (files.has("decision.json") && !decision) changed.add("decision.json");
  const savedStatus = label(state.status);
  const humanStatus =
    decision?.status === "accepted" || decision?.status === "rejected"
      ? decision.status
      : null;
  const decisionApplies =
    savedStatus === "awaiting_review" &&
    humanStatus !== null &&
    decision?.revision === attempts.at(-1)?.revision &&
    changed.size === 0 &&
    attempts.at(-1)?.checks.every((check) => check.verdict === "pass");
  return {
    id,
    updated,
    status: changed.size
      ? "stale"
      : decisionApplies
        ? humanStatus
        : savedStatus,
    savedStatus,
    cad: label(state.cad),
    solver: label(state.solver),
    inventory: label(state.inventory),
    error: label(state.error),
    spec,
    attempts,
    events,
    changed: [...changed],
    decision: decisionApplies ? decision : null,
    files: [...files.values()].filter((file) => !file.path.includes("/")),
  };
}

async function payload(req: IncomingMessage) {
  if (
    req.headers["content-type"]?.split(";")[0]?.trim() !== "application/json"
  ) {
    throw new HttpError(415, "Send an application/json request.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > bodyLimit) {
      req.resume();
      throw new HttpError(413, "Request exceeds the size limit.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function body(req: IncomingMessage) {
  const input = parseJson(await payload(req));
  if (!input) throw new HttpError(400, "Send a JSON object.");
  return input;
}

function textInput(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpError(400, `Provide nonblank text up to ${max} characters.`);
  }
  return value;
}

function attachments(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20)
    throw new HttpError(400, "Supply up to 20 attachment references.");
  return value.map((item: unknown) => textInput(item, 512));
}

function only(input: Record<string, unknown>, fields: string[]) {
  if (Object.keys(input).some((key) => !fields.includes(key)))
    throw new HttpError(400, "Unexpected request field.");
}

async function intakeRequest(
  adapter: StudioIntake | undefined,
  req: IncomingMessage,
  parts: string[],
) {
  if (!adapter)
    throw new HttpError(
      503,
      "Requirements intake is awaiting T04 integration.",
    );
  try {
    if (req.method === "POST" && parts.length === 0) {
      const input = await body(req);
      only(input, ["brief", "attachments", "projectKind"]);
      return await adapter.create(
        textInput(input.brief, 16_000),
        attachments(input.attachments),
        input.projectKind === undefined
          ? undefined
          : textInput(input.projectKind, 40),
      );
    }
    const [id, action] = parts;
    if (!intakeId.test(id ?? ""))
      throw new HttpError(404, "Intake unavailable.");
    if (req.method === "GET" && parts.length === 1)
      return await adapter.show(id);
    if (
      req.method === "POST" &&
      parts.length === 2 &&
      (action === "answer" || action === "confirm")
    ) {
      const input = await body(req);
      if (typeof input.digest !== "string" || !sha256.test(input.digest))
        throw new HttpError(400, "Supply the displayed brief digest.");
      if (action === "confirm") {
        only(input, ["digest", "mode"]);
        if (input.mode !== "confirm" && input.mode !== "explore")
          throw new HttpError(400, "Choose confirm or explore.");
        return await adapter.confirm(
          id,
          input.digest,
          input.mode === "explore",
        );
      }
      only(input, ["digest", "field", "value", "attachments"]);
      if (
        typeof input.field !== "string" ||
        !/^[a-z][a-zA-Z0-9]{0,63}$/.test(input.field)
      )
        throw new HttpError(400, "Invalid requirement field.");
      return await adapter.answer(
        id,
        input.field,
        {
          value: textInput(input.value, 4_000),
          attachments: attachments(input.attachments),
        },
        input.digest,
      );
    }
    throw new HttpError(404, "Intake action unavailable.");
  } catch (error) {
    const code = (error as { exitCode?: number })?.exitCode;
    const status =
      code === 2
        ? 400
        : code === 3
          ? 404
          : code === 4
            ? 409
            : code === 5
              ? 422
              : null;
    if (status && error instanceof Error)
      throw new HttpError(status, error.message);
    throw error;
  }
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

/** Build the HTTP handler. Use startStudio() to enforce loopback binding. */
export function createStudio(options: StudioOptions = {}) {
  const root = resolve(options.runs ?? (process.env.HARDCODE_RUNS || "runs"));
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    try {
      const host = `127.0.0.1:${req.socket.localPort}`;
      if (
        req.socket.remoteAddress !== "127.0.0.1" ||
        req.headers.host !== host
      ) {
        throw new HttpError(403, "Use the Studio loopback address.");
      }
      if (req.method !== "GET" && req.method !== "POST")
        throw new HttpError(405, "Method unavailable.");
      if (req.method === "POST" && req.headers.origin !== `http://${host}`) {
        throw new HttpError(403, "Send mutations from the Studio origin.");
      }
      const raw = (req.url ?? "").split("?")[0];
      // Match the raw path. URL normalization can hide dot segments before routing.
      if (!raw.startsWith("/") || !/^\/[a-zA-Z0-9/._-]*$/.test(raw))
        throw new HttpError(404, "Route unavailable.");
      const staticFile = staticFiles.get(raw);
      if (req.method === "GET" && staticFile) {
        const [name, type] = staticFile;
        const content = await readFile(new URL(name, assets));
        res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
        res.end(content);
        return;
      }
      if (raw === "/api/studies") {
        if (req.method === "GET")
          return json(
            res,
            catalogue.map(({ id, title, brief, output, change }) => ({
              id,
              title,
              brief,
              output,
              change,
              inputs: JSON.parse(example(id)).inputs,
            })),
          );
        const source = (await payload(req)).toString("utf8");
        try {
          const { id, files, result } = await runStudy(source, root);
          return json(res, { id, files, result }, 201);
        } catch (error) {
          throw new HttpError(422, String(error));
        }
      }
      if (raw.startsWith("/api/studies/") && req.method === "GET") {
        const [, , , study, name, ...extra] = raw.split("/");
        if (
          extra.length ||
          !intakeId.test(study) ||
          !name ||
          !/^[a-z0-9-]+\.(?:step|stl|json|csv|txt|svg)$/.test(name)
        )
          throw new HttpError(404, "Unrecognized study file.");
        try {
          const dir = await within(root, ["projects", study], true);
          const path = await within(dir, [name]);
          const manifest = await within(dir, ["manifest.json"]);
          if ((await lstat(path)).size > artifactLimit)
            throw new HttpError(413, "File too large.");
          const bytes = await readFile(path);
          const saved = JSON.parse(await readFile(manifest, "utf8"));
          if (
            saved.id !== study ||
            inspect(dir).status !== "current" ||
            (name !== "manifest.json" &&
              saved.files[name] !==
                createHash("sha256").update(bytes).digest("hex"))
          )
            throw new HttpError(
              409,
              "Study changed. Rerun before using this file.",
            );
          const svg = name.endsWith(".svg");
          res.writeHead(200, {
            "Content-Type": svg ? "image/svg+xml" : "application/octet-stream",
            "Content-Disposition":
              (svg ? "inline" : "attachment") + '; filename="' + name + '"',
            "Content-Security-Policy": "default-src 'none'; sandbox",
          });
          return res.end(bytes);
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(404, "Study evidence unavailable.");
        }
      }
      if (raw === "/api/config" && req.method === "GET")
        return json(res, {
          intake: Boolean(options.intake),
          projectOptions: options.intake?.projectOptions,
        });
      if (raw === "/api/examples" && req.method === "GET") {
        const rows = JSON.parse(
          await readFile(
            new URL("../examples/engineers/projects.json", import.meta.url),
            "utf8",
          ),
        );
        return json(
          res,
          rows.map(({ id, title, brief }: Record<string, string>) => ({
            id,
            title,
            brief,
          })),
        );
      }
      if (raw === "/api/intake" || raw.startsWith("/api/intake/")) {
        const parts =
          raw === "/api/intake"
            ? []
            : raw.slice("/api/intake/".length).split("/");
        if (
          req.method === "GET" &&
          parts.length === 2 &&
          parts[1] === "requirements.sdoc" &&
          intakeId.test(parts[0]) &&
          options.intake?.exportStrictDoc
        ) {
          const doc = await options.intake.exportStrictDoc(parts[0]);
          res.writeHead(200, {
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": 'attachment; filename="requirements.sdoc"',
          });
          res.end(doc);
          return;
        }
        return json(
          res,
          await intakeRequest(options.intake, req, parts),
          parts.length === 0 ? 201 : 200,
        );
      }
      if (req.method === "GET" && raw === "/api/runs")
        return json(res, await listRuns(root));
      const [, api, runs, id, action, ...parts] = raw.split("/");
      if (
        req.method === "GET" &&
        api === "api" &&
        runs === "runs" &&
        runId.test(id ?? "")
      ) {
        if (action === undefined) return json(res, await inspectRun(root, id));
        if (action === "files" && allowArtifact(parts)) {
          const saved = await readState(root, id);
          if (!saved) throw new HttpError(404, "Run unavailable.");
          const file = await artifact(root, id, parts);
          if (!file) throw new HttpError(404, "Artifact unavailable.");
          const hashes = record(saved.state.hashes);
          const current = hashes[parts.join("/")] ?? hashes[parts.join("\\")];
          const pinned = new URLSearchParams(req.url?.split("?")[1]).get(
            "sha256",
          );
          const actual = createHash("sha256").update(file.bytes).digest("hex");
          if (
            (current !== undefined && current !== actual) ||
            (pinned !== null && (pinned !== actual || current !== pinned))
          )
            throw new HttpError(409, "Evidence changed. Reload the report.");
          const name = parts.at(-1)!;
          const inline = /\.(?:jsonl?|sdoc|log)$/.test(name);
          res.writeHead(200, {
            "Content-Type": inline
              ? "text/plain; charset=utf-8"
              : "application/octet-stream",
            "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
            "Content-Length": file.bytes.length,
          });
          res.end(file.bytes);
          return;
        }
      }
      throw new HttpError(404, "Route unavailable.");
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError)
        return json(res, { error: error.message }, error.status);
      console.error("Studio request failed", error);
      return json(res, { error: "Studio could not read the local data." }, 500);
    }
  });
}

export async function startStudio(
  options: StudioOptions & { port?: number } = {},
) {
  const server = createStudio(options);
  const port = options.port ?? Number(process.env.HARDCODE_STUDIO_PORT || 4173);
  const host = "127.0.0.1";
  await new Promise<void>((ready, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      ready();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Studio is missing a TCP address.");
  return { server, url: `http://${host}:${address.port}` };
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) ===
    fileURLToPath(pathToFileURL(process.argv[1]))
) {
  // Keep the isolated worktree runnable. The integrated checkout supplies the fixed sibling module.
  const module = new URL("./intake.ts", import.meta.url);
  const available = await lstat(module).then(
    () => true,
    (error: unknown) => {
      if (missing(error)) return false;
      throw error;
    },
  );
  const runs = resolve(process.env.HARDCODE_RUNS || "runs");
  const intake: StudioIntake | undefined = available
    ? (await import(module.href)).intakeStore(runs)
    : undefined;
  const { url } = await startStudio({ runs, intake });
  console.log(`Hardcode Studio · ${url}`);
}
