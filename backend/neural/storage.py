from sqlalchemy import LargeBinary
from sqlmodel import Field, Session, SQLModel


class NeuralModel(SQLModel, table=True):
    __tablename__ = "neural_models"
    __table_args__ = {"sqlite_autoincrement": True}

    id: int | None = Field(default=None, primary_key=True)
    team_id: int = Field(foreign_key="teams.id", index=True)
    name: str
    parameters: bytes = Field(sa_type=LargeBinary, nullable=False)
    size_bytes: int


class NeuralVersion(SQLModel, table=True):
    __tablename__ = "neural_versions"

    version_id: int = Field(primary_key=True, foreign_key="algorithm_versions.id")
    model_id: int = Field(foreign_key="neural_models.id", index=True)


def owned_model(db: Session, team_id: int, model_id: int) -> NeuralModel | None:
    model = db.get(NeuralModel, model_id)
    return model if model is not None and model.team_id == team_id else None
