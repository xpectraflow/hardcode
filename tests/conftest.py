import json
import os
import subprocess
from pathlib import Path

import pytest


@pytest.fixture
def cli(tmp_path, monkeypatch):
    monkeypatch.setenv("HARDCODE_RUNS", str(tmp_path))

    def invoke(*args, fails=False):
        result = subprocess.run(
            ["node", "src/main.ts", *args],
            check=False,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if fails:
            assert result.returncode != 0
            return result.stderr
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)

    return invoke


@pytest.fixture
def single(tmp_path):
    def create(thickness):
        spec = json.loads(Path("examples/shelf.json").read_text())
        spec["thicknesses_mm"] = [thickness]
        path = tmp_path / "single.json"
        path.write_text(json.dumps(spec))
        return path

    return create


@pytest.fixture(
    params=[
        "build123d",
        pytest.param(
            "freecad",
            marks=pytest.mark.skipif(
                os.getenv("TEST_FREECAD") != "1", reason="requires FreeCADCmd"
            ),
        ),
    ]
)
def cad(request):
    return request.param
