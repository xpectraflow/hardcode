"""Durable, revision-specific messages for independent specialist clients."""

import sqlite3
from contextlib import closing
from typing import Literal

from . import api

Role = Literal["systems", "cad", "analysis", "procurement", "verification"]


def handoff(
    run_id: str,
    revision: int,
    sender: Role,
    recipient: Role,
    message: str,
    request_id: str,
    reply_to: str | None = None,
):
    """Ask a specialist or return a result. Reuse the request ID on retries."""
    state = api.inspect_run(run_id)
    if state["status"] not in ("awaiting_review", "exhausted"):
        raise ValueError("Requires a completed study with current evidence")
    if not 1 <= revision <= len(state["attempts"]):
        raise ValueError("Unknown revision")
    if sender == recipient or not message.strip() or not request_id.strip():
        raise ValueError("Specify distinct roles, a message and a unique request ID")
    sha = state["attempts"][revision - 1]["step_sha256"]
    values = (request_id, revision, sha, sender, recipient, message, reply_to)
    with closing(sqlite3.connect(api.ROOT / run_id / "messages.db")) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS messages(
          id TEXT PRIMARY KEY, revision INTEGER, step_sha256 TEXT, sender TEXT,
          recipient TEXT, message TEXT, reply_to TEXT)""")
        db.execute("BEGIN IMMEDIATE")
        if reply_to is not None:
            parent = db.execute(
                "SELECT revision, sender, recipient FROM messages WHERE id=?",
                (reply_to,),
            ).fetchone()
            if parent != (revision, recipient, sender):
                raise ValueError(
                    "Reply must reverse the original handoff on the same revision"
                )
        db.execute("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,?,?)", values)
        if (
            db.execute("SELECT * FROM messages WHERE id=?", (request_id,)).fetchone()
            != values
        ):
            raise ValueError("ID already used for a different handoff")
    return {"id": request_id, "step_sha256": sha}


def inbox(run_id: str, recipient: Role):
    """Read messages for this role, oldest first. Roles are labels, not authenticated identities."""
    state = api.inspect_run(run_id)
    path = api.ROOT / run_id / "messages.db"
    rows = []
    if path.exists():
        with closing(sqlite3.connect(path)) as db:
            db.row_factory = sqlite3.Row
            rows = [
                dict(row)
                for row in db.execute(
                    "SELECT * FROM messages WHERE recipient=? ORDER BY rowid",
                    (recipient,),
                )
            ]
    return {"status": state["status"], "messages": rows}
