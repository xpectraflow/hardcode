import json
from pathlib import Path

import pytest

from hardcode import api
from hardcode.models import Spec
from hardcode.providers import Odoo


@pytest.fixture
def spec(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "ROOT", tmp_path)
    return Spec.model_validate_json(Path("examples/shelf.json").read_text())


def test_loop(spec):
    run = api.design(spec, "build123d")
    state = api.inspect_run(run["id"])
    assert state["status"] == "awaiting_review"
    assert len(state["attempts"]) == 4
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
    api.review(run["id"], "accepted", "Test fixture")
    with pytest.raises(ValueError):
        api.review(run["id"], "rejected", "Second reviewer")
    (api.ROOT / run["id"] / "rev-4" / "plate.step").write_text("changed")
    assert api.inspect_run(run["id"])["status"] == "stale"


def test_exhausted(spec):
    run = api.design(spec.model_copy(update={"thicknesses_mm": [4]}), "build123d")
    assert run["status"] == "exhausted"
    with pytest.raises(ValueError):
        api.review(run["id"], "accepted", "Too thin")


def test_failure(spec, monkeypatch):
    def fail(*args):
        raise RuntimeError("CAD unavailable")

    monkeypatch.setattr(api.CAD_TOOLS["freecad"], "build", fail)
    with pytest.raises(RuntimeError):
        api.design(spec)
    assert (
        json.loads(next(api.ROOT.glob("*/state.json")).read_text())["status"]
        == "failed"
    )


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


def test_handoffs(spec):
    from hardcode.handoffs import handoff, inbox

    run = api.design(spec, "build123d")["id"]
    for _ in range(2):
        handoff(run, 3, "systems", "procurement", "Check availability", "q1")
    assert len(inbox(run, "procurement")["messages"]) == 1
    with pytest.raises(ValueError):
        handoff(run, 4, "procurement", "systems", "No stock", "r1", "q1")
    handoff(run, 3, "procurement", "systems", "No stock", "r1", "q1")
    assert inbox(run, "systems")["messages"][0]["reply_to"] == "q1"
