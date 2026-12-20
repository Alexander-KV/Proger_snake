from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt, model_validator

from backend.training.protocol import SOURCE_LIMIT

ModelId = Annotated[StrictInt, Field(gt=0, le=2**63 - 1)]
ControllerType = Literal["python", "neural"]
DEFAULT_CONTROLLER_TYPES: tuple[ControllerType, ...] = ("python", "neural")


class ControllerInput(BaseModel):
    source: str | None = Field(default=None, max_length=SOURCE_LIMIT)
    model_id: ModelId | None = None

    @model_validator(mode="after")
    def one_controller(self):
        if (self.source is None) == (self.model_id is None):
            raise ValueError("Укажите Python-код или нейросеть.")
        if self.source is not None and (
            not self.source.strip() or len(self.source.encode()) > SOURCE_LIMIT
        ):
            raise ValueError("Добавьте исходный код размером до 8000 байт.")
        return self
