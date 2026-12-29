import { parseInput } from "./json.ts";
import { roundtrip } from "./contracts.ts";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { cad, inventory, designSchema } from "./workers.ts";
import { design, inspect, review, runId } from "./workflow.ts";
import { handoff, inbox, handoffSchema, inboxSchema } from "./handoffs.ts";

function capabilities() {
  return {
    part: "solid aluminium rectangular cantilever",
    cad: cad.options,
    analysis: ["beam"],
    inventory: inventory.options,
    purchasing: "read only",
  };
}
async function serve() {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { StdioServerTransport } =
    await import("@modelcontextprotocol/sdk/server/stdio.js");
  const server = new McpServer({ name: "Hardcode", version: "0.1.0" });
  const response = (value: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  });
  server.registerTool(
    "capabilities",
    { description: "List available engineering providers" },
    () => response(capabilities()),
  );
  server.registerTool(
    "design",
    {
      description:
        "Try plate thicknesses in order until feasible. Set lightest for M4 to try the thinnest first.",
      inputSchema: designSchema,
    },
    async (input) => response(await design(input)),
  );
  server.registerTool(
    "inspect_run",
    {
      description: "Check evidence and inspect results",
      inputSchema: z.strictObject({ run_id: runId }),
    },
    ({ run_id }) => response(inspect(run_id)),
  );
  server.registerTool(
    "handoff",
    {
      description:
        "Send a revision-specific question or reply. Reuse request_id for retries.",
      inputSchema: handoffSchema,
    },
    (input) => response(handoff(input)),
  );
  server.registerTool(
    "inbox",
    {
      description: "Read messages for a role, oldest first",
      inputSchema: inboxSchema,
    },
    (input) => response(inbox(input)),
  );
  await server.connect(new StdioServerTransport());
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "validate":
      return roundtrip(args[0]);
    case "mcp":
      return serve();
    case "tools":
      return capabilities();
    case "inspect": {
      const s = inspect(args[0]);
      if (
        args.includes("--strict") &&
        !["awaiting_review", "accepted"].includes(s.status)
      )
        process.exitCode = 2;
      return s;
    }
    case "review":
      return review(args[0], args[1], args[2]);
    case "run": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
          cad: { type: "string" },
          inventory: { type: "string" },
          lightest: { type: "boolean" },
        },
      });
      if (positionals.length !== 1)
        throw Error("Expected one specification file");
      return design(
        designSchema.parse({
          ...values,
          spec: parseInput(readFileSync(positionals[0], "utf8")),
        }),
      );
    }
    default:
      throw Error("Expected tools, run, inspect, review or mcp");
  }
}
try {
  const value = await main();
  if (value !== undefined) console.log(JSON.stringify(value, null, 2));
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
