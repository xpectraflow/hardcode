import asyncio
import json
import os
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def test_external_agent(tmp_path, cad):
    async def exercise():
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "hardcode", "mcp"],
            env={
                "HARDCODE_RUNS": str(tmp_path),
                "FREECAD_CMD": os.getenv("FREECAD_CMD", ""),
            },
        )
        async with stdio_client(params) as streams, ClientSession(*streams) as client:
            await client.initialize()
            assert {t.name for t in (await client.list_tools()).tools} == {
                "design",
                "inspect_run",
                "capabilities",
                "handoff",
                "inbox",
            }
            result = await client.call_tool(
                "design",
                {
                    "cad": cad,
                    "spec": json.loads(Path("examples/shelf.json").read_text()),
                },
            )
            assert not result.isError, result.content
            run_id = next(tmp_path.iterdir()).name
            evidence = await client.call_tool("inspect_run", {"run_id": run_id})
            assert (
                not evidence.isError and "awaiting_review" in evidence.content[0].text
            )

            question = {
                "run_id": run_id,
                "revision": 3,
                "sender": "systems",
                "recipient": "procurement",
                "message": "Check availability",
                "request_id": "q1",
            }
            for _ in range(2):
                assert not (await client.call_tool("handoff", question)).isError
            assert (
                await client.call_tool("handoff", {**question, "message": "Conflict"})
            ).isError
            inbox = await client.call_tool(
                "inbox", {"run_id": run_id, "recipient": "procurement"}
            )
            assert len(json.loads(inbox.content[0].text)["messages"]) == 1
            reply = {
                "run_id": run_id,
                "revision": 4,
                "sender": "procurement",
                "recipient": "systems",
                "message": "No stock",
                "request_id": "r1",
                "reply_to": "q1",
            }
            assert (await client.call_tool("handoff", reply)).isError
            reply["revision"] = 3
            assert not (await client.call_tool("handoff", reply)).isError
            inbox = await client.call_tool(
                "inbox", {"run_id": run_id, "recipient": "systems"}
            )
            assert json.loads(inbox.content[0].text)["messages"][0]["reply_to"] == "q1"

    asyncio.run(exercise())
