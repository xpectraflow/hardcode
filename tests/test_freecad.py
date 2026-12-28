import os
from zipfile import ZipFile

import pytest


@pytest.mark.skipif(os.getenv("TEST_FREECAD") != "1", reason="requires FreeCADCmd")
def test_native_document(tmp_path, cli, single):
    result = cli("run", single(10))
    native = tmp_path / result["id"] / "rev-1" / "plate.FCStd"
    with ZipFile(native) as doc:
        assert b"Part::Box" in doc.read("Document.xml")
    assert cli("inspect", result["id"])["status"] == "awaiting_review"
