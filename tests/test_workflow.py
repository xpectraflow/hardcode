import json

import pytest

from hardcode.providers import Odoo


def test_loop(cli, tmp_path):
    run = cli("run", "examples/shelf.json", "--cad", "build123d")["id"]
    state = cli("inspect", run)
    assert state["status"] == "awaiting_review"
    first, _, third, last = state["attempts"]
    assert first["analysis"]["deflection_mm"] == pytest.approx(
        4 * 50 * 300**3 / (69000 * 100 * 4**3)
    )
    assert third["checks"]["SHELF-STOCK"] is False
    assert (
        last["analysis"]["step_sha256"]
        == last["bom"]["step_sha256"]
        == last["step_sha256"]
    )
    cli("review", run, "accepted", "Test fixture")
    assert "Cannot review accepted" in cli(
        "review", run, "rejected", "Second reviewer", fails=True
    )
    (tmp_path / run / "rev-4" / "plate.step").write_text("changed")
    assert cli("inspect", run)["status"] == "stale"


def test_exhausted(cli, single):
    run = cli("run", single(4), "--cad", "build123d")
    assert run["status"] == "exhausted"
    assert "Cannot review exhausted" in cli(
        "review", run["id"], "accepted", "Too thin", fails=True
    )


def test_failure(cli, tmp_path, monkeypatch):
    monkeypatch.setenv("FREECAD_CMD", str(tmp_path / "missing.exe"))
    assert "cad failed" in cli("run", "examples/shelf.json", fails=True)
    assert (
        json.loads(next(tmp_path.glob("*/state.json")).read_text())["status"]
        == "failed"
    )


def test_invalid_spec(cli, tmp_path, single):
    assert "thicknesses_mm" in cli("run", single(-1), fails=True)
    assert not list(tmp_path.glob("*/state.json"))


def test_odoo(monkeypatch):
    source = Odoo()
    row = {
        "currency_id": [1, "USD"],
        "uom_id": [1, "Units"],
        "standard_price": 21.0,
        "free_qty": 2.0,
    }
    monkeypatch.setattr(source, "query", lambda *args: [row])
    assert source.lookup("example").available == 2
    row["currency_id"] = [2, "EUR"]
    with pytest.raises(ValueError):
        source.lookup("example")
