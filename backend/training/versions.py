from colorsys import hls_to_rgb
from secrets import randbits

from sqlalchemy import func
from sqlmodel import Session, select

from backend.models import (
    AlgorithmSelection,
    AlgorithmVersion,
    BlockVersion,
    MatchPreparation,
    MatchRound,
)
from backend.neural.controller import DEFAULT_CONTROLLER_TYPES, ControllerType
from backend.neural.format import controller_payload
from backend.neural.storage import NeuralModel, NeuralVersion
from backend.training.blocks import BlockProgram
from backend.training.maps import (
    MAX_SNAKES,
    ArenaConfig,
    FoodSettings,
    MapDraft,
    generate_map,
    materialize_map,
    round_food,
)
from backend.training.protocol import BlockSource
from backend.training.state import ArenaState, encode_state

ROUND_FORMAT = 2
TEAM_COLORS = (
    "#377a44",
    "#265e9d",
    "#ae510b",
    "#784594",
    "#9f3053",
    "#20767b",
    "#9c6924",
    "#5844ad",
    "#a93720",
    "#566622",
    "#176884",
    "#832b79",
    "#4f525f",
    "#ac386e",
    "#256355",
    "#635241",
)

TEAM_COLORS += tuple(
    "#{:02x}{:02x}{:02x}".format(
        *(
            round(component * 255)
            for component in hls_to_rgb(
                index * 0.61803398875 % 1, (0.32, 0.43, 0.52)[index % 3], 0.7
            )
        )
    )
    for index in range(MAX_SNAKES - len(TEAM_COLORS))
)


def round_colors(round_data: MatchRound, players: list[dict]) -> dict:
    return round_data.game.get(
        "snake_colors", dict(zip((str(p["id"]) for p in players), TEAM_COLORS))
    )


def personal_versions(db: Session, match_id: int, team_id: int):
    selected = db.get(AlgorithmSelection, (match_id, team_id))
    return [
        {
            "id": v.id,
            "name": v.name,
            **(
                {"model_id": model_id}
                if model_id is not None
                else {"blocks": program}
                if program is not None
                else {"source": v.source}
            ),
            "submitted_at": v.submitted_at,
            "selected": selected is not None and selected.version_id == v.id,
        }
        for v, model_id, program in db.exec(
            select(AlgorithmVersion, NeuralVersion.model_id, BlockVersion.program)
            .outerjoin(BlockVersion, BlockVersion.version_id == AlgorithmVersion.id)
            .outerjoin(NeuralVersion, NeuralVersion.version_id == AlgorithmVersion.id)
            .where(
                AlgorithmVersion.match_id == match_id,
                AlgorithmVersion.team_id == team_id,
            )
            .order_by(AlgorithmVersion.number.desc())
        )
    ][::-1]


def find_request(db, match_id, team_id, key):
    return db.exec(
        select(AlgorithmVersion).where(
            AlgorithmVersion.match_id == match_id,
            AlgorithmVersion.team_id == team_id,
            AlgorithmVersion.request_id == key,
        )
    ).first()


def submit(
    db,
    match_id,
    team_id,
    source,
    key,
    now,
    model: NeuralModel | None = None,
    blocks: BlockProgram | None = None,
):
    number = (
        db.exec(
            select(func.max(AlgorithmVersion.number)).where(
                AlgorithmVersion.match_id == match_id,
                AlgorithmVersion.team_id == team_id,
            )
        ).one()
        or 0
    )
    version = AlgorithmVersion(
        match_id=match_id,
        team_id=team_id,
        number=number + 1,
        name=model.name if model is not None else f"Версия #{number + 1}",
        source=source,
        submitted_at=now,
        request_id=key,
    )
    db.add(version)
    if blocks is not None:
        db.flush()
        db.add(
            BlockVersion(
                version_id=version.id, program=blocks.model_dump(exclude_defaults=True)
            )
        )
    if model is not None:
        db.flush()
        db.add(NeuralVersion(version_id=version.id, model_id=model.id))
        db.merge(
            AlgorithmSelection(
                match_id=match_id, team_id=team_id, version_id=version.id
            )
        )


def version_kind(db: Session, version_id: int) -> ControllerType:
    if db.get(BlockVersion, version_id) is not None:
        return "blocks"
    return "neural" if db.get(NeuralVersion, version_id) is not None else "python"


def version_controller(db: Session, version_id: int):
    link = db.get(NeuralVersion, version_id)
    if link is not None:
        return controller_payload(db.get_one(NeuralModel, link.model_id).parameters)
    source = db.get_one(AlgorithmVersion, version_id).source
    return BlockSource(source) if db.get(BlockVersion, version_id) else source


def round_versions(
    db: Session,
    match_id: int,
    allowed: tuple[ControllerType, ...] = DEFAULT_CONTROLLER_TYPES,
):
    rows = (
        select(
            AlgorithmVersion.team_id,
            AlgorithmVersion.id,
            AlgorithmVersion.name,
            NeuralVersion.model_id,
            BlockVersion.version_id,
        )
        .outerjoin(BlockVersion, BlockVersion.version_id == AlgorithmVersion.id)
        .outerjoin(NeuralVersion, NeuralVersion.version_id == AlgorithmVersion.id)
        .outerjoin(
            AlgorithmSelection,
            (AlgorithmSelection.match_id == AlgorithmVersion.match_id)
            & (AlgorithmSelection.team_id == AlgorithmVersion.team_id)
            & (AlgorithmSelection.version_id == AlgorithmVersion.id),
        )
        .where(AlgorithmVersion.match_id == match_id)
        .order_by(
            AlgorithmSelection.version_id.is_not(None).desc(),
            AlgorithmVersion.number.desc(),
        )
    )
    chosen = {}
    for team_id, version_id, name, model_id, block_id in db.exec(rows):
        kind = (
            "blocks"
            if block_id is not None
            else "neural"
            if model_id is not None
            else "python"
        )
        if kind in allowed:
            chosen.setdefault(team_id, (version_id, name))
    return chosen


def freeze(
    db: Session,
    round_data: MatchRound,
    board_size: int,
    map_draft: dict | None,
    *,
    tick_limit: int,
    allowed: tuple[ControllerType, ...] = DEFAULT_CONTROLLER_TYPES,
    rules: dict | None = None,
    food: dict | None = None,
    capacity: int | None = None,
) -> bool:
    preparation = db.get_one(MatchPreparation, round_data.match_id)
    chosen = round_versions(db, round_data.match_id, allowed)
    versions, names = {}, {}
    players, skipped = [], []
    for player in preparation.participants:
        team_id = player["id"]
        version = chosen.get(team_id)
        if version is None:
            skipped.append(player)
        else:
            players.append((team_id, player["name"]))
            versions[str(team_id)], names[str(team_id)] = version

    enough = len(players) >= 2
    if map_draft is not None or (enough and food is not None):
        if map_draft is not None:
            state = materialize_map(MapDraft.model_validate(map_draft))
        else:
            state = generate_map(
                ArenaConfig(
                    width=board_size,
                    height=board_size,
                    snake_count=capacity or len(players),
                ),
                round_data.match_id,
            )
        if food is not None:
            state = round_food(state, FoodSettings.model_validate(food), randbits(53))
        state = state.model_copy(
            update={
                "snakes": tuple(
                    snake.model_copy(update={"id": team_id, "name": name})
                    for snake, (team_id, name) in zip(state.snakes, players)
                )
                if enough
                else (),
            }
        )
    elif enough:
        state = generate_map(
            ArenaConfig(width=board_size, height=board_size, snake_count=len(players)),
            round_data.match_id,
            players,
        )
    else:
        state = ArenaState(width=board_size, height=board_size, snakes=())
    state = state.model_copy(update={"tick_limit": tick_limit})
    if rules:
        state = ArenaState.model_validate({**state.model_dump(), "rules": rules})
    colors = round_colors(round_data, preparation.participants)
    skins = round_data.game.get("snake_skins", {})
    round_data.game = {
        "format": ROUND_FORMAT,
        "state": encode_state(state),
        "versions": versions,
        "version_names": names,
        "snake_colors": {team: colors[team] for team in versions},
        "snake_skins": {team: skins[team] for team in versions if team in skins},
        "roster_colors": colors,
        "roster_skins": skins,
        "memories": {},
        "errors": {},
        "skipped": skipped,
        "finish_reason": None if enough else "not_enough_algorithms",
    }
    return enough
