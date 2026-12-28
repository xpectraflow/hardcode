import asyncio
import json
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def test_external_agent(tmp_path):
    async def exercise():
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "hardcode", "mcp"],
            env={"HARDCODE_RUNS": str(tmp_path)},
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
                    "cad": "build123d",
                    "spec": json.loads(Path("examples/shelf.json").read_text()),
                },
            )
            assert not result.isError, result.content
            run_id = next(tmp_path.iterdir()).name
            evidence = await client.call_tool("inspect_run", {"run_id": run_id})
            assert (
                not evidence.isError and "awaiting_review" in evidence.content[0].text
            )

    asyncio.run(exercise())
