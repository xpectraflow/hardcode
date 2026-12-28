# Hardcode architecture

A person specifies the product, supervises exceptions and reviews evidence. An agent client calls the same operations as the CLI. Each discipline owns its tools. A design revision is the common unit of work.

## Runtime boundary

TypeScript owns the CLI and stdio MCP server in `src/main.ts`, the revision loop, requirements, verification and review in `src/workflow.ts`, and SQLite messaging in `src/handoffs.ts`. Both entry points use the same operations. Review is CLI-only.

`src/workers.ts` starts a Python process for each engineering operation. It writes one JSON request to stdin and validates one JSON response from stdout with Zod. Errors use stderr and a nonzero exit. CAD receives the plate, provider and revision folder, writes the model and mesh, and returns measured geometry. After STEP inspection the coordinator dispatches analysis and inventory concurrently with the same plate dimensions. Only the coordinator writes study state, computes checks and decides whether to iterate. Python providers in `hardcode/worker.py` do not choose the next revision. Starting fresh processes isolates native libraries at the cost of repeated imports.

## Running locally today

```mermaid
flowchart TD
    Agent[MCP client] --> API[Local operations]
    CLI --> API
    API --> S[Systems coordinator]
    S --> R[StrictDoc requirements]
    S --> CAD[FreeCAD or build123d]
    CAD --> G[Reopen STEP and check solid]
    G --> A[Beam analysis]
    G --> B[Catalog or Odoo inventory]
    A --> V[Requirement checks]
    B --> V
    V -->|Failed IDs and next candidate| S
    V -->|Pass| H[Human review via CLI]
    V -->|Candidates exhausted| X[Unresolved report]
```

Each invocation has a unique directory. Each revision records dimensions, STEP geometry, a mesh preview, analysis and a one-line BOM. A SHA-256 digest binds the analysis and BOM to the inspected STEP. The study uses the verified dimensions. The coordinator tries distinct thicknesses in the supplied order. It stops at the first passing option or reports exhaustion. Missing inventory fails the cost and stock checks. Provider errors stop the run. JSON state is replaced atomically. JSONL records handoffs and feedback. Inspection rechecks artifact hashes and supersedes prior decisions with stale status on mismatch. This detects accidental edits under a trusted local filesystem. The event log and state are mutable local files.

## Design influences

- [T3 Code architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md) places execution with the owning environment and keeps provider details behind contracts. Here the typed worker requests, validated results and MCP schemas form that boundary. The first coordinator uses snapshots and a journal. Durable queued execution is a future step.
- [Orca worktrees](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/worktrees.mdx) isolate concurrent tasks. Hardcode isolates binary artifacts by run and revision directory. Git tracks the scripts and specifications. Product data management systems should own native CAD checkout and release.
- [AgentCAD](https://github.com/jdilla1277/agentcad) illustrates the split between a machine-readable tool and a review surface. [Multica](https://multica.ai/docs/workflows) illustrates explicit return paths when work fails review.

## Expansion contract

1. Generalize Plate into versioned part and assembly schemas. Preserve native CAD, coordinate system, units, material, stable component IDs, references and neutral exports. Model drawings and changes as independent artifacts. A STEP interchange file does not preserve every native feature.
2. Add a worker registry advertising supported operations, formats, versions, workstation identity, queue capacity and license availability. Bind each job to an explicit provider. Reject unsupported operations before dispatch. For NX Open and SolidWorks API, run adapters on customer-managed licensed hosts, serialize access per CAD session, and return artifact references. Verify each adapter against native save, reopen and exchange tests.
3. Introduce persisted tasks with an input digest, assigned role, attempt, lease and dependency IDs. Use an outbox for dispatch, deduplicate retries, and reject results for superseded revisions. Give different model providers the same typed task and evidence contracts. Keep conversational questions scoped to the work item. Return requests for missing inputs to the originating specialist.
4. Add mesh and solver adapters with material, units, boundary selections, convergence and validity criteria. Cache by all input hashes and tool versions. Invalidate downstream evidence on any relevant change. Require a separate verification step before acceptance.
5. Expand purchasing to supplier quotes, expiry dates, currencies, quantities and alternative parts. Require explicit authenticated authorization for order placement and record the external order ID for reconciliation.
6. Expose project, task, artifact and decision views to a future UI. Use authenticated reviewer identities and durable decision history for deployment. Today review is a local CLI action and is outside the MCP tool list.

## Controller boundaries

The first slice exposes a deterministic specialist workflow to external AI clients. It runs no model internally. There is no persistent distributed queue or automatic recovery after process termination. A fresh run is isolated. Review uses an atomic hard link to publish a decision only once on local filesystems supporting hard links, including NTFS.
