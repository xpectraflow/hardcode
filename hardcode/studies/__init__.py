"""Bounded component studies. Schema units are part of the field names."""

import csv
import json
from decimal import Decimal
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

Positive = Annotated[float, Field(gt=0, le=1e9)]
Nonnegative = Annotated[float, Field(ge=0, le=1e9)]
Name = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,47}$")]


def dec(value):
    """Compare dimensions at the shortest round-trip decimal representation."""
    return Decimal(str(value))


class Spec(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def distinct(values):
    require(len(set(values)) == len(values), "Duplicate identifiers or sample points")


class Output:
    def __init__(self, folder: Path):
        self.folder = folder

    def table(self, name, rows):
        with (self.folder / (name + ".csv")).open(
            "x", encoding="utf-8", newline=""
        ) as f:
            writer = csv.DictWriter(f, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)

    def text(self, name, content):
        (self.folder / name).write_text(content, encoding="utf-8")

    def result(self, decision, values, limits):
        return {"decision": decision, "values": values, "limitations": limits}

    def save(self, data):
        self.text("result.json", json.dumps(data, indent=2, allow_nan=False) + "\n")
