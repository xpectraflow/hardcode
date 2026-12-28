from pathlib import Path
from typing import Annotated, Protocol

from pydantic import BaseModel, ConfigDict, Field, PositiveFloat, PositiveInt


class Record(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, allow_inf_nan=False, strict=True
    )


class Plate(Record):
    length: PositiveInt
    width: PositiveInt
    thickness: PositiveInt

    @property
    def sku(self):
        return f"AL-{self.length}x{self.width}x{self.thickness}"


class Stock(Record):
    available: Annotated[float, Field(ge=0)]
    price_usd: PositiveFloat


class CAD(Protocol):
    def build(self, plate: Plate, folder: Path) -> dict:
        """Write STEP and STL, then return inspected dimensions and volume."""


class Inventory(Protocol):
    def lookup(self, sku: str) -> Stock | None: ...


class Analysis(Protocol):
    def evaluate(self, plate: Plate, load: float) -> dict[str, float]: ...
