from sqlmodel import Session

from backend.models import TrainingMap


def owned_map(db: Session, team_id: int, map_id: int) -> TrainingMap | None:
    row = db.get(TrainingMap, map_id)
    return row if row is not None and row.team_id == team_id else None
