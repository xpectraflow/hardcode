from pathlib import Path
from typing import Annotated, Protocol

from pydantic import BaseModel, ConfigDict, Field, PositiveFloat, PositiveInt


class Record(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, allow_inf_nan=False, strict=True
    )


class Spec(Record):
    length_mm: PositiveInt
    width_mm: PositiveInt
    thicknesses_mm: Annotated[list[PositiveInt], Field(min_length=1, max_length=32)]
    tip_load_n: PositiveFloat
    max_deflection_mm: PositiveFloat
    max_stress_mpa: PositiveFloat
    max_price_usd: PositiveFloat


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
    def build(self, plate: Plate, folder: Path) -> None:
        """Write plate.step to folder, in millimeters."""


class Inventory(Protocol):
    def lookup(self, sku: str) -> Stock | None: ...


class Analysis(Protocol):
    def evaluate(self, plate: Plate, load: float) -> dict[str, float]: ...
