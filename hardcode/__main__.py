"""Compatibility launcher for the TypeScript CLI and MCP server."""

import subprocess
import sys
from pathlib import Path

if __name__ == "__main__":
    entry = Path(__file__).resolve().parents[1] / "src" / "main.ts"
    sys.exit(subprocess.call(["node", str(entry), *sys.argv[1:]]))
