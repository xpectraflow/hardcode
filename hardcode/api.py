import json
import os
import re
from pathlib import Path

from .models import Spec
from .providers import Catalog, Odoo
from .workflow import CAD_TOOLS, SOLVERS, digest, execute

ROOT = Path(os.environ.get("HARDCODE_RUNS", "runs")).resolve()
STOCK = Path(os.environ.get("HARDCODE_STOCK", "examples/stock.json")).resolve()


def capabilities():
    """List registered providers and supported operations."""
    return {
        "part": "solid aluminium rectangular cantilever",
        "cad": list(CAD_TOOLS),
        "analysis": list(SOLVERS),
        "inventory": ["catalog", "odoo"],
        "purchasing": "read only",
    }


def design(spec: Spec, cad: str = "freecad", inventory: str = "catalog"):
    """Try the given plate thicknesses in order, stopping at the first feasible option."""
    if cad not in CAD_TOOLS or inventory not in ("catalog", "odoo"):
        raise ValueError("Unknown controller")
    source = Catalog(STOCK) if inventory == "catalog" else Odoo()
    return execute(spec, ROOT, cad, source)


def inspect_run(run_id: str):
    """Return specialist handoffs, evidence and changed or missing files."""
    if not re.fullmatch("[0-9a-f]{32}", run_id):
        raise ValueError("Invalid run ID")
    folder = ROOT / run_id
    state = json.loads((folder / "state.json").read_text())
    state["events"] = [
        json.loads(line) for line in (folder / "events.jsonl").read_text().splitlines()
    ]
    state["changed"] = [
        key
        for key, value in state.pop("hashes", {}).items()
        if not (folder / key).is_file() or digest(folder / key) != value
    ]
    if state["changed"]:
        state["status"] = "stale"
    for record in state["attempts"]:
        rev = folder / f"rev-{record['revision']}"
        for name in ["analysis", "bom"]:
            path = rev / f"{name}.json"
            if str(path.relative_to(folder)) not in state["changed"]:
                record[name] = json.loads(path.read_text())
    decision = folder / "decision.json"
    if decision.is_file() and state["status"] == "awaiting_review":
        state.update(json.loads(decision.read_text()))
    return state


def review(run_id: str, decision: str, reason: str):
    """Record a human review locally. Excluded from the MCP tool list."""
    import fcntl

    from .workflow import write

    if decision not in ("accepted", "rejected") or not reason.strip():
        raise ValueError("Provide a decision and reason")
    if not re.fullmatch("[0-9a-f]{32}", run_id):
        raise ValueError("Invalid run ID")
    with (ROOT / run_id / ".review.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = inspect_run(run_id)
        if state["status"] != "awaiting_review":
            raise ValueError(f"Cannot review {state['status']} run")
        result = {
            "status": decision,
            "reason": reason,
            "revision": state["attempts"][-1]["revision"],
        }
        write(ROOT / run_id / "decision.json", result)
        return result


def serve():
    from mcp.server.fastmcp import FastMCP

    from .handoffs import handoff, inbox

    server = FastMCP("Hardcode")
    for tool in [capabilities, design, inspect_run, handoff, inbox]:
        server.tool()(tool)
    server.run(transport="stdio")
