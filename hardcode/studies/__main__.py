import json
import platform
import re
import sys
from importlib import import_module
from pathlib import Path

from . import Output, require


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "Repeated JSON field")
    return obj


def main(folder):
    data = json.loads(
        (folder / "input.json").read_bytes().decode("utf-8-sig"),
        object_pairs_hook=unique,
    )
    require(
        isinstance(data, dict) and set(data) == {"project", "basis", "inputs"},
        "Expected project, basis and inputs",
    )
    code = data["project"]
    require(
        isinstance(code, str) and re.fullmatch("[AMVS][1-5]", code) and code != "M4",
        "Unknown project",
    )
    require(
        data["basis"] in ("fixture", "user-unverified"),
        "Specify fixture or user-unverified",
    )
    module = import_module("." + code.lower(), __package__)
    spec = module.Input.model_validate(data["inputs"])
    if data["basis"] == "fixture":
        path = (
            Path(__file__).resolve().parents[2]
            / "examples"
            / "studies"
            / f"{code}.json"
        )
        require(
            data == json.loads(path.read_text(encoding="utf-8-sig")),
            "Invalid fixture claim. Mark edited inputs user-unverified.",
        )
    output = Output(folder)
    result = module.solve(spec, output)
    output.save(
        dict(
            project=code,
            basis=data["basis"],
            python=platform.python_version(),
            scope="Preliminary study only. No physical validation or release approval.",
            **result,
        )
    )


if __name__ == "__main__":
    try:
        main(Path(sys.argv[1]))
    except (ValueError, OSError, ArithmeticError) as e:
        sys.exit(str(e))
