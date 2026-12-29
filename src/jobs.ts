import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  renameSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Row = Record<string, unknown>;
type State = "queued" | "running" | "succeeded" | "failed" | "cancelled";
type AttemptState =
  "running" | "succeeded" | "failed" | "expired" | "invalidated" | "cancelled";
type Artifact = { digest: string; bytes: number };

export type JobDefinition = {
  id: string;
  dependencies?: string[];
  evidence?: string[];
  maxAttempts?: number;
  project?: string;
  briefRevision?: string;
  candidate?: string;
  taskId?: string;
  role?: string;
  allowedTools?: string[];
  resultSchema?: string;
};

export type JobResult = {
  metadata?: Json;
  schema?: string;
  files?: Record<string, string>;
};

type Manifest = {
  metadata: Json;
  schema: string | null;
  files: Record<string, Artifact>;
};
type Inputs = {
  evidence: Record<string, Artifact>;
  dependencies: Record<string, { attempt: string; digest: string }>;
};

export type Lease = {
  job: JobDefinition;
  attempt: string;
  generation: number;
  ordinal: number;
  expiresAt: number;
  inputDigest: string;
  inputs: Inputs;
};

type Completion = {
  status: "published" | "duplicate" | "stale" | "conflict";
  digest: string;
  current: boolean;
};

function object(value: unknown, name: string): Row {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  ) {
    throw new Error(`${name} must be an object`);
  }
  return value as Row;
}

function string(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new Error(`${name} must be a nonempty string without NUL characters`);
  }
  return value;
}

function positiveInteger(value: unknown, name: string, max: number): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > max
  ) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`);
  const entries = Array.from(value, (entry) => string(entry, name));
  if (new Set(entries).size !== entries.length)
    throw new Error(`Duplicate ${name} entry`);
  return entries.sort();
}

function definition(value: unknown): JobDefinition {
  const input = object(value, "job");
  const job: JobDefinition = {
    id: string(input.id, "id"),
    dependencies: strings(input.dependencies ?? [], "dependencies"),
    evidence: strings(input.evidence ?? [], "evidence"),
    maxAttempts: positiveInteger(
      input.maxAttempts ?? 3,
      "maxAttempts",
      1_000_000,
    ),
    allowedTools: strings(input.allowedTools ?? [], "allowedTools"),
  };
  for (const key of [
    "project",
    "briefRevision",
    "candidate",
    "taskId",
    "role",
    "resultSchema",
  ] as const) {
    if (input[key] !== undefined) job[key] = string(input[key], key);
  }
  return job;
}

function canonical(value: unknown): string {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${Array.from(value, canonical).join(",")}]`;
  const row = object(value, "JSON value");
  return `{${Object.keys(row)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(row[key])}`)
    .join(",")}}`;
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function fingerprint(path: string, copyTo?: number): Artifact {
  const fd = openSync(path, "r");
  try {
    if (!fstatSync(fd).isFile()) {
      throw Object.assign(new Error(`Expected a regular file: ${path}`), {
        code: "EISDIR",
      });
    }
    const hash = createHash("sha256");
    const block = Buffer.allocUnsafe(64 * 1024);
    let bytes = 0;
    for (;;) {
      const count = readSync(fd, block, 0, block.length, null);
      if (count === 0) break;
      bytes += count;
      const chunk = block.subarray(0, count);
      hash.update(chunk);
      if (copyTo !== undefined) writeFileSync(copyTo, chunk);
    }
    return { digest: hash.digest("hex"), bytes };
  } finally {
    closeSync(fd);
  }
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

export class JobStore {
  readonly root: string;
  private readonly db: DatabaseSync;

  constructor(root = process.env.HARDCODE_RUNS ?? "runs") {
    this.root = resolve(string(root, "run root"));
    mkdirSync(this.root, { recursive: true });
    this.db = new DatabaseSync(join(this.root, "jobs.sqlite"));
    try {
      this.db.exec("PRAGMA busy_timeout = 10000; PRAGMA synchronous = FULL;");
      const version = this.db
        .prepare("PRAGMA user_version")
        .get()?.user_version;
      if (version === 0) this.initialize();
      else if (version !== 1)
        throw new Error(`Unsupported jobs database version ${version}`);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  private initialize(): void {
    this.transaction(() => {
      if (this.db.prepare("PRAGMA user_version").get()?.user_version === 1)
        return;
      this.db.exec(`
        CREATE TABLE jobs (
          id TEXT PRIMARY KEY, spec TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
          generation INTEGER NOT NULL DEFAULT 1, max_attempts INTEGER NOT NULL,
          active_attempt TEXT, current_attempt TEXT
        );
        CREATE TABLE dependencies (
          job TEXT NOT NULL REFERENCES jobs(id), parent TEXT NOT NULL REFERENCES jobs(id),
          PRIMARY KEY (job, parent)
        );
        CREATE INDEX dependencies_parent ON dependencies(parent);
        CREATE TABLE evidence_inputs (
          job TEXT NOT NULL REFERENCES jobs(id), name TEXT NOT NULL, PRIMARY KEY (job, name)
        );
        CREATE INDEX evidence_inputs_name ON evidence_inputs(name);
        CREATE TABLE evidence (
          name TEXT PRIMARY KEY, digest TEXT NOT NULL, bytes INTEGER NOT NULL
        );
        CREATE TABLE attempts (
          id TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id), generation INTEGER NOT NULL,
          ordinal INTEGER NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL,
          inputs TEXT NOT NULL, input_digest TEXT NOT NULL, finished INTEGER,
          result TEXT, result_digest TEXT, error TEXT,
          UNIQUE (job, generation, ordinal)
        );
        CREATE INDEX attempts_expiry ON attempts(state, expires);
        CREATE TABLE events (
          seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL,
          job TEXT, attempt TEXT, detail TEXT NOT NULL
        );
        PRAGMA user_version = 1;
      `);
    });
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private event(
    kind: string,
    job: string | null,
    attempt: string | null,
    detail: Json = {},
  ): void {
    this.db
      .prepare(
        "INSERT INTO events(at, kind, job, attempt, detail) VALUES (?, ?, ?, ?, ?)",
      )
      .run(Date.now(), kind, job, attempt, canonical(detail));
  }

  artifactPath(hash: string): string {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid SHA-256 digest");
    return join(this.root, "content", hash.slice(0, 2), hash);
  }

  private intact(artifact: Artifact): boolean {
    try {
      const actual = fingerprint(this.artifactPath(artifact.digest));
      return (
        actual.digest === artifact.digest && actual.bytes === artifact.bytes
      );
    } catch (error) {
      if (errorCode(error) === "ENOENT" || errorCode(error) === "EISDIR")
        return false;
      throw error;
    }
  }

  private storeFile(source: string): Artifact {
    const staging = join(this.root, "staging");
    mkdirSync(staging, { recursive: true });
    const temporary = join(staging, randomUUID());
    try {
      const fd = openSync(temporary, "wx");
      let artifact: Artifact;
      try {
        artifact = fingerprint(source, fd);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      const target = this.artifactPath(artifact.digest);
      mkdirSync(dirname(target), { recursive: true });
      try {
        // Linking publishes the whole blob and fails if another writer already owns the name.
        linkSync(temporary, target);
      } catch (error) {
        if (errorCode(error) !== "EEXIST") throw error;
        if (!this.intact(artifact))
          this.transaction(() => {
            if (this.intact(artifact)) return;
            this.auditContent();
            renameSync(target, target + ".corrupt-" + randomUUID());
            linkSync(temporary, target);
          });
      }
      return artifact;
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  enqueue(spec: JobDefinition): JobDefinition {
    const job = definition(spec);
    const encoded = canonical(job);
    return this.transaction(() => {
      const existing = this.db
        .prepare("SELECT spec FROM jobs WHERE id = ?")
        .get(job.id);
      if (existing) {
        if (existing.spec !== encoded)
          throw new Error(
            `Job already exists with a different definition: ${job.id}`,
          );
        return job;
      }
      const lookup = this.db.prepare("SELECT 1 FROM jobs WHERE id = ?");
      for (const parent of job.dependencies ?? []) {
        if (!lookup.get(parent))
          throw new Error(`Dependency must already exist: ${parent}`);
      }
      this.db
        .prepare("INSERT INTO jobs(id, spec, max_attempts) VALUES (?, ?, ?)")
        .run(job.id, encoded, job.maxAttempts ?? 3);
      for (const parent of job.dependencies ?? []) {
        this.db
          .prepare("INSERT INTO dependencies(job, parent) VALUES (?, ?)")
          .run(job.id, parent);
      }
      for (const name of job.evidence ?? []) {
        this.db
          .prepare("INSERT INTO evidence_inputs(job, name) VALUES (?, ?)")
          .run(job.id, name);
      }
      this.event("queued", job.id, null);
      return job;
    });
  }

  setEvidence(name: string, path: string): Artifact {
    string(name, "evidence name");
    const artifact = this.storeFile(string(path, "file path"));
    return this.transaction(() => {
      if (!this.intact(artifact))
        throw new Error(`Evidence content is missing or corrupt: ${name}`);
      const previous = this.db
        .prepare("SELECT digest FROM evidence WHERE name = ?")
        .get(name);
      if (previous?.digest === artifact.digest) return artifact;
      this.db
        .prepare(
          `
        INSERT INTO evidence(name, digest, bytes) VALUES (?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET digest = excluded.digest, bytes = excluded.bytes
      `,
        )
        .run(name, artifact.digest, artifact.bytes);
      this.event("evidence_changed", null, null, {
        name,
        previous: (previous?.digest as string | undefined) ?? null,
        ...artifact,
      });
      this.invalidateEvidence(name);
      return artifact;
    });
  }

  private invalidateEvidence(name: string): void {
    const roots = this.db
      .prepare("SELECT job FROM evidence_inputs WHERE name = ?")
      .all(name);
    this.invalidate(
      roots.map((row) => row.job as string),
      `evidence:${name}`,
    );
  }

  private invalidate(roots: string[], reason: string): void {
    const jobs = this.db
      .prepare(
        `
      WITH RECURSIVE affected(id) AS (
        SELECT value FROM json_each(?)
        UNION
        SELECT dependencies.job FROM dependencies JOIN affected ON dependencies.parent = affected.id
      )
      SELECT jobs.id, active_attempt, current_attempt FROM jobs JOIN affected USING(id)
      WHERE state <> 'cancelled' ORDER BY jobs.rowid
    `,
      )
      .all(JSON.stringify(roots));
    for (const row of jobs) {
      const id = row.id as string;
      const active = row.active_attempt as string | null;
      const current = row.current_attempt as string | null;
      if (active) this.finishAttempt(active, "invalidated");
      this.db
        .prepare(
          `
        UPDATE jobs SET state = 'queued', generation = generation + 1,
                        active_attempt = NULL, current_attempt = NULL WHERE id = ?
      `,
        )
        .run(id);
      this.event("invalidated", id, active ?? current, { reason });
    }
  }

  private finishAttempt(
    id: string,
    state: AttemptState,
    error: string | null = null,
  ): void {
    this.db
      .prepare(
        "UPDATE attempts SET state = ?, finished = ?, error = ? WHERE id = ?",
      )
      .run(state, Date.now(), error, id);
  }

  private endUnsuccessful(
    id: string,
    job: string,
    ordinal: number,
    max: number,
    state: "expired" | "failed",
    error: string | null = null,
  ): void {
    this.finishAttempt(id, state, error);
    const nextState = ordinal < max ? "queued" : "failed";
    this.db
      .prepare("UPDATE jobs SET state = ?, active_attempt = NULL WHERE id = ?")
      .run(nextState, job);
    this.event(state, job, id, { nextState, error });
  }

  private expire(now: number): number {
    const expired = this.db
      .prepare(
        `
      SELECT attempts.id, job, ordinal, max_attempts FROM attempts
      JOIN jobs ON active_attempt = attempts.id
      WHERE attempts.state = 'running' AND expires <= ? ORDER BY attempts.rowid
    `,
      )
      .all(now);
    for (const row of expired) {
      this.endUnsuccessful(
        row.id as string,
        row.job as string,
        row.ordinal as number,
        row.max_attempts as number,
        "expired",
      );
    }
    return expired.length;
  }

  recover(): number {
    return this.transaction(() => this.expire(Date.now()));
  }

  private auditContent(): number {
    let corrupt = 0;
    const verified = new Map<string, boolean>();
    const intact = (artifact: Artifact) => {
      const key = `${artifact.digest}:${artifact.bytes}`;
      const valid = verified.get(key) ?? this.intact(artifact);
      verified.set(key, valid);
      return valid;
    };
    for (const row of this.db
      .prepare("SELECT name, digest, bytes FROM evidence ORDER BY name")
      .all()) {
      const name = row.name as string;
      if (intact(row as Artifact)) continue;
      corrupt++;
      this.db.prepare("DELETE FROM evidence WHERE name = ?").run(name);
      this.event("evidence_corrupt", null, null, {
        name,
        digest: row.digest as string,
      });
      this.invalidateEvidence(name);
    }
    const results = this.db
      .prepare(
        `
      SELECT jobs.id, current_attempt, result FROM jobs
      JOIN attempts ON current_attempt = attempts.id ORDER BY jobs.rowid
    `,
      )
      .all();
    for (const row of results) {
      const manifest = JSON.parse(row.result as string) as Manifest;
      if (Object.values(manifest.files).every(intact)) continue;
      corrupt++;
      const job = row.id as string;
      this.event("result_corrupt", job, row.current_attempt as string);
      // A corrupt ancestor may already have invalidated this result in the same audit.
      if (
        this.db
          .prepare("SELECT current_attempt FROM jobs WHERE id = ?")
          .get(job)?.current_attempt
      ) {
        this.invalidate([job], "result content is missing or corrupt");
      }
    }
    return corrupt;
  }

  audit(): number {
    return this.transaction(() => this.auditContent());
  }

  claim(leaseMs = 60_000): Lease | null {
    positiveInteger(leaseMs, "leaseMs", 86_400_000);
    return this.transaction(() => {
      this.auditContent();
      this.expire(Date.now());
      const row = this.db
        .prepare(
          `
        SELECT id, spec, generation FROM jobs
        WHERE state = 'queued'
          AND NOT EXISTS (
            SELECT 1 FROM dependencies JOIN jobs parent ON parent.id = dependencies.parent
            WHERE dependencies.job = jobs.id AND parent.current_attempt IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM evidence_inputs LEFT JOIN evidence USING(name)
            WHERE evidence_inputs.job = jobs.id AND evidence.digest IS NULL
          )
        ORDER BY jobs.rowid LIMIT 1
      `,
        )
        .get();
      if (!row) return null;
      const id = row.id as string;
      const generation = row.generation as number;
      const ordinal = this.db
        .prepare(
          "SELECT count(*) + 1 AS ordinal FROM attempts WHERE job = ? AND generation = ?",
        )
        .get(id, generation)?.ordinal as number;
      const evidence = this.db
        .prepare(
          `
        SELECT name, digest, bytes FROM evidence_inputs JOIN evidence USING(name) WHERE job = ?
      `,
        )
        .all(id);
      const dependencies = this.db
        .prepare(
          `
      SELECT parent, attempts.id AS attempt, result_digest FROM dependencies JOIN jobs ON jobs.id = parent
        JOIN attempts ON attempts.id = current_attempt WHERE dependencies.job = ?
      `,
        )
        .all(id);
      const inputs: Inputs = {
        evidence: Object.fromEntries(
          evidence.map((item) => [
            item.name as string,
            { digest: item.digest as string, bytes: item.bytes as number },
          ]),
        ),
        dependencies: Object.fromEntries(
          dependencies.map((item) => [
            item.parent as string,
            {
              attempt: item.attempt as string,
              digest: item.result_digest as string,
            },
          ]),
        ),
      };
      const encoded = canonical(inputs);
      const dependencyDigests = Object.fromEntries(
        dependencies.map((item) => [item.parent, item.result_digest]),
      );
      const inputDigest = digest(
        canonical({
          job: JSON.parse(row.spec as string),
          evidence: inputs.evidence,
          dependencies: dependencyDigests,
        }),
      );
      const attempt = randomUUID();
      const expiresAt = Date.now() + leaseMs;
      this.db
        .prepare(
          `
        INSERT INTO attempts(id, job, generation, ordinal, state, expires, inputs, input_digest)
        VALUES (?, ?, ?, ?, 'running', ?, ?, ?)
      `,
        )
        .run(attempt, id, generation, ordinal, expiresAt, encoded, inputDigest);
      this.db
        .prepare(
          "UPDATE jobs SET state = 'running', active_attempt = ? WHERE id = ?",
        )
        .run(attempt, id);
      this.event("claimed", id, attempt, {
        generation,
        ordinal,
        expiresAt,
        inputDigest,
      });
      return {
        job: JSON.parse(row.spec as string) as JobDefinition,
        attempt,
        generation,
        ordinal,
        expiresAt,
        inputs,
        inputDigest,
      };
    });
  }

  private attempt(id: string): Row | undefined {
    return this.db
      .prepare(
        `
      SELECT attempts.*, active_attempt, current_attempt, max_attempts, spec
      FROM attempts JOIN jobs ON jobs.id = attempts.job WHERE attempts.id = ?
    `,
      )
      .get(id);
  }

  renew(attempt: string, leaseMs = 60_000): number | null {
    string(attempt, "attempt");
    positiveInteger(leaseMs, "leaseMs", 86_400_000);
    return this.transaction(() => {
      const now = Date.now();
      this.expire(now);
      const row = this.attempt(attempt);
      if (row?.active_attempt !== attempt) return null;
      const expiresAt = Math.max(row.expires as number, now + leaseMs);
      this.db
        .prepare("UPDATE attempts SET expires = ? WHERE id = ?")
        .run(expiresAt, attempt);
      this.event("renewed", row.job as string, attempt, { expiresAt });
      return expiresAt;
    });
  }

  complete(attempt: string, value: JobResult): Completion {
    string(attempt, "attempt");
    const input = object(value, "result");
    const schema =
      input.schema === undefined ? null : string(input.schema, "result schema");
    const metadata = JSON.parse(canonical(input.metadata ?? null)) as Json;
    const sources = Object.entries(object(input.files ?? {}, "result files"));
    for (const [name, path] of sources) {
      string(name, "artifact name");
      string(path, "artifact path");
    }
    const files = Object.fromEntries(
      sources.map(([name, path]) => [name, this.storeFile(path as string)]),
    );
    const encoded = canonical({ schema, metadata, files });
    const resultDigest = digest(encoded);
    return this.transaction(() => {
      this.auditContent();
      const intact = Object.values(files).every((artifact) =>
        this.intact(artifact),
      );
      this.expire(Date.now());
      const row = this.attempt(attempt);
      const job = (row?.job as string | undefined) ?? null;
      if (row?.state === "succeeded" && row.result_digest === resultDigest) {
        return {
          status: "duplicate",
          digest: resultDigest,
          current: row.current_attempt === attempt,
        };
      }
      if (row?.active_attempt !== attempt) {
        const status =
          row?.state === "succeeded" && row.current_attempt === attempt
            ? "conflict"
            : "stale";
        this.event("result_rejected", job, attempt, {
          status,
          digest: resultDigest,
          manifest: JSON.parse(encoded) as Json,
        });
        return { status, digest: resultDigest, current: false };
      }
      const spec = JSON.parse(row.spec as string) as JobDefinition;
      if (
        !intact ||
        (spec.resultSchema !== undefined && spec.resultSchema !== schema)
      ) {
        throw new Error(
          intact
            ? `Expected result schema ${spec.resultSchema}`
            : "Result content is missing or corrupt",
        );
      }
      this.finishAttempt(attempt, "succeeded");
      this.db
        .prepare(
          "UPDATE attempts SET result = ?, result_digest = ? WHERE id = ?",
        )
        .run(encoded, resultDigest, attempt);
      this.db
        .prepare(
          `
        UPDATE jobs SET state = 'succeeded', active_attempt = NULL, current_attempt = ? WHERE id = ?
      `,
        )
        .run(attempt, job);
      this.event("published", job, attempt, { digest: resultDigest });
      return { status: "published", digest: resultDigest, current: true };
    });
  }

  fail(
    attempt: string,
    error: string,
  ): "failed" | "duplicate" | "stale" | "conflict" {
    string(attempt, "attempt");
    string(error, "error");
    return this.transaction(() => {
      this.expire(Date.now());
      const row = this.attempt(attempt);
      if (row?.state === "failed")
        return row.error === error ? "duplicate" : "conflict";
      if (row?.active_attempt !== attempt) return "stale";
      this.endUnsuccessful(
        attempt,
        row.job as string,
        row.ordinal as number,
        row.max_attempts as number,
        "failed",
        error,
      );
      return "failed";
    });
  }

  private job(id: string): Row {
    const row = this.db
      .prepare("SELECT * FROM jobs WHERE id = ?")
      .get(string(id, "job id"));
    if (!row) throw new Error(`Unknown job: ${id}`);
    return row;
  }

  cancel(id: string): boolean {
    return this.transaction(() => {
      const job = this.job(id);
      if (job.state === "cancelled") return false;
      const attempt = job.active_attempt as string | null;
      if (attempt) this.finishAttempt(attempt, "cancelled");
      this.db
        .prepare(
          `
        UPDATE jobs SET state = 'cancelled', active_attempt = NULL, current_attempt = NULL WHERE id = ?
      `,
        )
        .run(id);
      this.event(
        "cancelled",
        id,
        attempt ?? (job.current_attempt as string | null),
      );
      const children = this.db
        .prepare("SELECT job FROM dependencies WHERE parent = ?")
        .all(id);
      this.invalidate(
        children.map((row) => row.job as string),
        `cancelled dependency:${id}`,
      );
      return true;
    });
  }

  retry(id: string): boolean {
    return this.transaction(() => {
      const job = this.job(id);
      if (job.state !== "failed" && job.state !== "cancelled") return false;
      this.db
        .prepare(
          "UPDATE jobs SET state = 'queued', generation = generation + 1 WHERE id = ?",
        )
        .run(id);
      this.event("retried", id, null);
      return true;
    });
  }

  status(id: string) {
    this.audit();
    const row = this.job(id);
    return {
      job: JSON.parse(row.spec as string) as JobDefinition,
      state: row.state as State,
      generation: row.generation as number,
      activeAttempt: row.active_attempt as string | null,
      currentAttempt: row.current_attempt as string | null,
    };
  }

  history(id: string) {
    this.job(id);
    return this.db
      .prepare(
        "SELECT * FROM attempts WHERE job = ? ORDER BY generation, ordinal",
      )
      .all(id)
      .map((row) => ({
        attempt: row.id as string,
        generation: row.generation as number,
        ordinal: row.ordinal as number,
        state: row.state as AttemptState,
        expiresAt: row.expires as number,
        finishedAt: row.finished as number | null,
        inputDigest: row.input_digest as string,
        inputs: JSON.parse(row.inputs as string) as Inputs,
        result:
          row.result === null
            ? null
            : (JSON.parse(row.result as string) as Manifest),
        digest: row.result_digest as string | null,
        error: row.error as string | null,
      }));
  }

  current(id: string) {
    return this.transaction(() => {
      this.auditContent();
      const attempt = this.job(id).current_attempt as string | null;
      if (!attempt) return null;
      const row = this.attempt(attempt)!;
      return {
        attempt,
        digest: row.result_digest as string,
        result: JSON.parse(row.result as string) as Manifest,
      };
    });
  }

  events(after = 0) {
    if (after !== 0)
      positiveInteger(after, "event cursor", Number.MAX_SAFE_INTEGER);
    return this.db
      .prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq")
      .all(after)
      .map((row) => ({
        ...row,
        detail: JSON.parse(row.detail as string) as Json,
      }));
  }
}

function readJson(source: string | undefined): unknown {
  return JSON.parse(
    readFileSync(source === "-" || source === undefined ? 0 : source, "utf8"),
  );
}

function cli(args: string[]): void {
  const [command, first, second] = args;
  if (!command || command === "help" || command === "--help") {
    process.stdout.write(`Usage: node src/jobs.ts <command> [args]
State is stored under HARDCODE_RUNS (default: ./runs). JSON defaults to stdin.
  enqueue [json-file|-]     claim [lease-ms]       recover
  complete attempt [json-file|-]                   renew attempt [lease-ms]
  fail attempt error        cancel job             retry job
  evidence name file        audit                  events [after-seq]
  status job                current job            history job
  artifact digest
`);
    return;
  }
  const store = new JobStore();
  const required = (value: string | undefined) => string(value, "argument");
  try {
    let result: unknown;
    switch (command) {
      case "enqueue":
        result = store.enqueue(readJson(first) as JobDefinition);
        break;
      case "claim":
        result = store.claim(first === undefined ? undefined : Number(first));
        break;
      case "recover":
        result = store.recover();
        break;
      case "complete":
        {
          const publication = store.complete(
            required(first),
            readJson(second) as JobResult,
          );
          if (!publication.current) process.exitCode = 2;
          result = publication;
        }
        break;
      case "renew":
        result = store.renew(
          required(first),
          second === undefined ? undefined : Number(second),
        );
        break;
      case "fail":
        result = store.fail(required(first), required(second));
        break;
      case "cancel":
        result = store.cancel(required(first));
        break;
      case "retry":
        result = store.retry(required(first));
        break;
      case "evidence":
        result = store.setEvidence(required(first), required(second));
        break;
      case "audit":
        result = store.audit();
        break;
      case "events":
        result = store.events(first === undefined ? undefined : Number(first));
        break;
      case "status":
        result = store.status(required(first));
        break;
      case "current":
        result = store.current(required(first));
        break;
      case "history":
        result = store.history(required(first));
        break;
      case "artifact":
        result = store.artifactPath(required(first));
        break;
      default:
        throw new Error(`Unknown command: ${command}`);
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    store.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    cli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
