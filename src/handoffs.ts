import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { z } from "zod";
import { directory, inspect, runId } from "./workflow.ts";

const role = z.enum([
  "systems",
  "cad",
  "analysis",
  "procurement",
  "verification",
]);
const text = z.string().regex(/\S/);
export const inboxSchema = z.strictObject({ run_id: runId, recipient: role });
export const handoffSchema = inboxSchema.extend({
  revision: z.int().positive(),
  sender: role,
  message: text,
  request_id: text,
  reply_to: text.nullish(),
});

function messages<T>(id: string, action: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(join(directory(id), "messages.db"));
  try {
    db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS messages(
 id TEXT PRIMARY KEY, revision INTEGER, step_sha256 TEXT, sender TEXT,
 recipient TEXT, message TEXT, reply_to TEXT)`);
    return action(db);
  } finally {
    db.close();
  }
}
export function handoff(input: z.infer<typeof handoffSchema>) {
  const { run_id, revision, sender, recipient, message, request_id, reply_to } =
    input;
  const state = inspect(run_id);
  if (!["awaiting_review", "exhausted"].includes(state.status))
    throw Error("Requires current completed study");
  const attempt = state.attempts[revision - 1];
  if (!attempt || sender === recipient)
    throw Error("Specify a valid revision and distinct roles");
  const sha = attempt.step_sha256;
  return messages(run_id, (db) => {
    db.exec("BEGIN IMMEDIATE");
    if (
      reply_to &&
      !db
        .prepare(
          "SELECT 1 FROM messages WHERE id=? AND revision=? AND sender=? AND recipient=? AND step_sha256=?",
        )
        .get(reply_to, revision, recipient, sender, sha)
    )
      throw Error(
        "Reply must reverse the original handoff on the same revision",
      );
    const values = [
      request_id,
      revision,
      sha,
      sender,
      recipient,
      message,
      reply_to ?? null,
    ];
    db.prepare("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,?,?)").run(
      ...values,
    );
    if (
      !db
        .prepare(
          "SELECT 1 FROM messages WHERE id=? AND revision=? AND step_sha256=? AND sender=? AND recipient=? AND message=? AND reply_to IS ?",
        )
        .get(...values)
    )
      throw Error("ID already used for a different handoff");
    db.exec("COMMIT");
    return { id: request_id, step_sha256: sha };
  });
}
export function inbox({ run_id, recipient }: z.infer<typeof inboxSchema>) {
  const { status } = inspect(run_id);
  return {
    status,
    messages: messages(run_id, (db) =>
      db
        .prepare("SELECT * FROM messages WHERE recipient=? ORDER BY rowid")
        .all(recipient),
    ),
  };
}
