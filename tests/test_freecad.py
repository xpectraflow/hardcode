"""Optional integration test against the installed desktop vendor runtime."""
import os
from pathlib import Path

import pytest

from hardcode import api
from hardcode.models import Spec


@pytest.mark.skipif(os.getenv("TEST_FREECAD") != "1", reason="requires FreeCADCmd")
def test_native_document(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "ROOT", tmp_path)
    spec = Spec.model_validate_json(Path("examples/shelf.json").read_text())
    result = api.design(spec.model_copy(update={"thicknesses_mm": [10]}))
    native = tmp_path / result["id"] / "rev-1" / "plate.FCStd"
    assert native.stat().st_size > 0
    assert api.inspect_run(result["id"])["status"] == "awaiting_review"
