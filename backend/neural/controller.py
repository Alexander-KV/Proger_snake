from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt, model_validator

from backend.training.blocks import BlockProgram, compile_blocks
from backend.training.protocol import SOURCE_LIMIT

ModelId = Annotated[StrictInt, Field(gt=0, le=2**63 - 1)]
ControllerType = Literal["python", "neural", "blocks"]
DEFAULT_CONTROLLER_TYPES: tuple[ControllerType, ...] = ("python", "neural")


class ControllerInput(BaseModel):
    source: str | None = Field(default=None, max_length=SOURCE_LIMIT)
    model_id: ModelId | None = None
    blocks: BlockProgram | None = None

    @property
    def kind(self) -> ControllerType:
        if self.blocks is not None:
            return "blocks"
        return "neural" if self.model_id is not None else "python"

    def python_source(self) -> str:
        return (
            compile_blocks(self.blocks)
            if self.blocks is not None
            else self.source or ""
        )

    @model_validator(mode="after")
    def one_controller(self):
        if (
            sum(
                value is not None for value in (self.source, self.model_id, self.blocks)
            )
            != 1
        ):
            raise ValueError("Укажите один способ управления.")
        if self.source is not None and (
            not self.source.strip() or len(self.source.encode()) > SOURCE_LIMIT
        ):
            raise ValueError("Добавьте исходный код размером до 8000 байт.")
        return self
