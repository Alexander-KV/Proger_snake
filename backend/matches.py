from random import sample
from time import time
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt, StringConstraints, field_validator
from sqlalchemy import case, delete, func, or_, text
from sqlmodel import Session, select

from backend import game
from backend.models import (
    AccountPhoto,
    AlgorithmSelection,
    AlgorithmVersion,
    BlockVersion,
    Match,
    MatchFrame,
    MatchMembership,
    MatchPreparation,
    MatchRound,
    MatchRoundResult,
    Team,
)
from backend.neural.controller import (
    DEFAULT_CONTROLLER_TYPES,
    ControllerInput,
    ControllerType,
)
from backend.neural.storage import NeuralVersion, owned_model
from backend.training import versions
from backend.training.maps import (
    MAX_SNAKES,
    ArenaConfig,
    FoodSettings,
    MapDraft,
    generate_map,
    materialize_map,
    round_food,
    snake_limit,
)
from backend.training.state import (
    ArenaState,
    MatchRules,
    TickInterval,
    arena_view,
    decode_state,
    encode_state,
)

MINIMUM_PLAYERS = 2
FRAME_STRIDE = 1001
MAP_EDITABLE_STATUSES = ("break", "preparing", "preparation_paused")
Minutes = Annotated[StrictInt, Field(ge=1, le=120)]
TickLimit = Annotated[StrictInt, Field(ge=1, le=1000)]


BoardSize = Literal[16, 24, 32, 48, 64, 80, 100]


class RoundScheduleEntry(BaseModel):
    map_draft: MapDraft | None = None
    map_name: Annotated[str, Field(max_length=80)] | None = None
    board_size: BoardSize | None = None
    food: FoodSettings | None = None
    preparation_minutes: Minutes
    break_before_minutes: Annotated[StrictInt, Field(ge=0, le=120)] | None = None
    tick_limit: TickLimit | None = None
    interval_ms: TickInterval | None = None


def round_schedule(match: Match) -> list[dict]:
    return match.round_schedule or [
        {"preparation_minutes": match.preparation_minutes, "break_before_minutes": None}
    ]


def round_rules(match: Match) -> dict | None:
    entry = round_schedule(match)[match.round_number - 1]
    if entry.get("interval_ms") is None:
        return match.rules
    return {**(match.rules or {}), "interval_ms": entry["interval_ms"]}


def editable_index(match: Match) -> int:
    return match.round_number if match.status == "break" else match.round_number - 1


def round_map(match: Match, index: int | None = None) -> tuple[int, dict | None]:
    if index is None:
        index = editable_index(match)
    entry = round_schedule(match)[index]
    if draft := entry.get("map_draft"):
        return draft["config"]["width"], {**draft, "name": entry.get("map_name")}
    if entry.get("board_size"):
        return entry["board_size"], None
    if match.map_draft and entry.get("map_name"):
        return match.board_size, {**match.map_draft, "name": entry["map_name"]}
    return match.board_size, match.map_draft


def validate_round_map(
    capacity: int,
    size: int | None,
    draft: MapDraft | None,
    food: FoodSettings | None,
    number: int,
) -> int:
    try:
        if draft:
            config = draft.config
            if capacity > min(
                config.snake_count, snake_limit(config.width, config.height)
            ):
                raise ValueError("На карте не хватает стартовых позиций.")
            arena = materialize_map(draft)
        elif size:
            if capacity > snake_limit(size, size):
                raise ValueError("На карте не хватает стартовых позиций.")
            if food is None:
                return size
            arena = generate_map(
                ArenaConfig(width=size, height=size, snake_count=capacity), 0
            )
        else:
            raise ValueError("Выберите карту для матча.")
        if food:
            round_food(arena, food, 0)
        return arena.width
    except ValueError as exc:
        prefix = f"Раунд {number}. " if number else ""
        raise MatchError("invalid_map", prefix + str(exc)) from exc


def match_tick_limit(match: Match, index: int | None = None) -> int:
    if index is None:
        index = editable_index(match)
    limit = round_schedule(match)[index].get("tick_limit")
    if limit is not None:
        return limit
    if match.tick_limit is not None:
        return match.tick_limit
    _, draft = round_map(match, index)
    if draft is not None:
        return draft["config"].get("tick_limit", game.MAX_TICKS)
    return game.MAX_TICKS


MatchId = Annotated[StrictInt, Field(gt=0, le=2**63 - 1)]


MatchName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class CreateMatch(BaseModel):
    name: MatchName | None = None
    rules: MatchRules | None = None
    capacity: Annotated[StrictInt, Field(ge=2, le=MAX_SNAKES)]
    board_size: BoardSize | None = None
    map_draft: MapDraft | None = None
    preparation_minutes: Annotated[StrictInt, Field(ge=1, le=120)] = 10
    tick_limit: TickLimit | None = None
    allowed_controller_types: Annotated[
        list[ControllerType],
        Field(min_length=1, max_length=3),
    ] = Field(default_factory=lambda: list(DEFAULT_CONTROLLER_TYPES))
    round_schedule: (
        Annotated[list[RoundScheduleEntry], Field(min_length=1, max_length=20)] | None
    ) = None

    @field_validator("round_schedule")
    @classmethod
    def validate_schedule(cls, value):
        if value and (
            value[0].break_before_minutes is not None
            or any(entry.break_before_minutes is None for entry in value[1:])
        ):
            raise ValueError("Укажите перерыв перед каждым раундом после первого.")
        return value

    @field_validator("allowed_controller_types")
    @classmethod
    def validate_controller_types(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Укажите каждый способ управления один раз.")
        return [kind for kind in (*DEFAULT_CONTROLLER_TYPES, "blocks") if kind in value]


def controller_types(match: Match) -> tuple[ControllerType, ...]:
    return tuple(match.allowed_controller_types or DEFAULT_CONTROLLER_TYPES)


def require_controller_type(match: Match, kind: ControllerType):
    if kind not in controller_types(match):
        raise MatchError(
            "controller_type_not_allowed",
            "Организатор не разрешил этот способ управления в матче.",
        )


class MatchTarget(BaseModel):
    match_id: MatchId
    invited: bool = False


RoundNumber = Annotated[StrictInt, Field(ge=1, le=20)]


class RoundTarget(MatchTarget):
    round_number: RoundNumber


class PlanPause(RoundTarget):
    enabled: bool


class ChangeTimer(RoundTarget):
    phase: Literal["preparing", "preparation_paused", "break"]
    operation: Literal["add", "set", "pause", "resume"]
    minutes: Minutes | None = None
    expected_seconds: float


class UpdateRoundSettings(MatchTarget):
    round_number: RoundNumber | None = None
    revision: Annotated[StrictInt, Field(ge=0)] | None = None
    food: FoodSettings | None = None
    interval_ms: TickInterval | None = None
    break_before_minutes: Annotated[StrictInt, Field(ge=0, le=120)] | None = None
    map_draft: MapDraft | None
    map_name: MatchName | None = None
    board_size: BoardSize | None = None
    tick_limit: TickLimit | None = None
    preparation_minutes: Minutes | None = None


class SelectSkin(MatchTarget):
    skin: Annotated[StrictInt, Field(ge=1, le=10)] | None


class SubmitVersion(MatchTarget, ControllerInput):
    pass


class SelectVersion(MatchTarget):
    version_id: MatchId


class RenameVersion(SelectVersion):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]


class Subscription(BaseModel):
    view: Literal["list", "lobby"]
    match_id: MatchId | None = None


class MatchError(Exception):
    def __init__(self, code: str, message: str, match_id: int | None = None):
        super().__init__(message)
        self.code = code
        self.match_id = match_id


def require_match(db: Session, match_id: int) -> Match:
    match = db.get(Match, match_id)
    if match is None:
        raise MatchError("match_not_found", "Матч не найден.")
    return match


def require_waiting(match: Match):
    if match.status == "closed":
        raise MatchError("match_closed", "Организатор отменил матч.")
    if match.status != "waiting":
        raise MatchError("match_not_waiting", "Матч уже начался.")


def player_count(db: Session, match_id: int) -> int:
    return db.exec(
        select(func.count())
        .select_from(MatchMembership)
        .where(
            MatchMembership.match_id == match_id,
            MatchMembership.role != "organizer_observer",
        )
    ).one()


def played_rounds_expression():
    archived = (
        select(func.count())
        .select_from(MatchRoundResult)
        .where(
            MatchRoundResult.match_id == Match.id,
            or_(
                MatchRoundResult.number < Match.round_number,
                Match.status == "closed",
            ),
            func.json_extract(MatchRoundResult.game, "$.finish_reason").is_(None),
        )
        .correlate(Match)
        .scalar_subquery()
    )
    current = case(
        (
            Match.status.in_(("break", "finished"))
            & MatchRound.match_id.is_not(None)
            & func.json_extract(MatchRound.game, "$.finish_reason").is_(None),
            1,
        ),
        else_=0,
    )
    return archived + current


def round_progress(match: Match, played_rounds: int) -> dict:
    return {
        "round_number": match.round_number,
        "round_count": len(round_schedule(match)),
        "played_rounds": played_rounds,
    }


def summarize(match: Match, count: int, played_rounds: int) -> dict:
    size, draft = round_map(match)
    return {
        "id": match.id,
        "name": match.name,
        "capacity": match.capacity,
        "board_size": size,
        **({"board_height": draft["config"]["height"]} if draft else {}),
        "participant_count": count,
        "status": match.status,
        **round_progress(match, played_rounds),
    }


def require_role(db: Session, team_id: int, role: Literal["organizer", "participant"]):
    if db.get_one(Team, team_id).role != role:
        raise MatchError("forbidden", "Действие недоступно для вашей роли.")


def standings(players, rounds, rules: MatchRules):
    rows = {
        p["id"]: {
            "id": p["id"],
            "name": p["name"],
            "points": 0,
            "score": 0,
            "played": 0,
            "wins": 0,
        }
        for p in players
    }
    for arena in rounds:
        for snake in arena["snakes"]:
            row = rows[snake["id"]]
            row["played"] += 1
            row["score"] += snake["score"]
            won = snake["id"] in arena["winners"]
            row["wins"] += int(won)
            row["points"] += 3 if won else 1

    played = sum(bool(arena["snakes"]) for arena in rounds)
    best_score = max((row["score"] for row in rows.values()), default=0)

    def ranking(row):
        wins, score = row["wins"], row["score"]
        if rules.scoring == "combined":
            # Общий знаменатель позволяет сравнивать команды до округления.
            value = rules.win_weight * wins * max(best_score, 1) + (
                100 - rules.win_weight
            ) * score * max(played, 1)
            return value, wins, score
        if rules.scoring == "wins":
            return wins, score
        if rules.scoring == "score":
            return score, wins
        return row["points"], score

    table = sorted(
        rows.values(),
        key=lambda row: (bool(row["played"]), *ranking(row), -row["id"]),
        reverse=True,
    )
    previous = None
    for index, row in enumerate(table, 1):
        key = (*ranking(row), bool(row["played"]))
        if rules.scoring == "combined":
            row["rating"] = round(key[0] / (max(played, 1) * max(best_score, 1)), 2)
        if key != previous:
            place = index
            previous = key
        row["place"] = place
    return table


def snapshot(db: Session, team_id: int, view: Subscription) -> dict:
    membership = db.get(MatchMembership, team_id)
    account = db.get_one(Team, team_id)
    if view.view == "list":
        counts = (
            select(MatchMembership.match_id, func.count().label("players"))
            .where(MatchMembership.role != "organizer_observer")
            .group_by(MatchMembership.match_id)
            .subquery()
        )
        rows = db.exec(
            select(
                Match,
                func.coalesce(
                    counts.c.players,
                    func.json_array_length(MatchPreparation.participants),
                    func.json_array_length(MatchRound.game, "$.snakes"),
                    0,
                ),
                played_rounds_expression(),
            )
            .outerjoin(counts, Match.id == counts.c.match_id)
            .outerjoin(
                MatchPreparation,
                (MatchPreparation.match_id == Match.id)
                & Match.status.in_(("finished", "closed")),
            )
            .outerjoin(
                MatchRound,
                (MatchRound.match_id == Match.id)
                & Match.status.in_(("break", "finished")),
            )
            .order_by(Match.created_at.desc(), Match.id.desc())
        )
        return {
            "current_match_id": membership.match_id if membership else None,
            "matches": [
                summarize(match, count, played) for match, count, played in rows
            ],
        }

    if view.match_id is None:
        raise MatchError("invalid_request", "Выберите матч.")
    match = require_match(db, view.match_id)
    if match.status == "closed":
        raise MatchError("match_closed", "Организатор отменил матч.")
    round_data = db.get(MatchRound, match.id)
    preparation = db.get(MatchPreparation, match.id)
    game_data = round_data.game if round_data else {}
    modern = game_data.get("format") == versions.ROUND_FORMAT
    if match.status == "finished":
        assert round_data is not None
        players = finished_players(round_data, preparation)
    else:
        players = [
            {"id": player_id, "name": name}
            for player_id, name in participants(db, match.id)
        ]

    if match.status == "waiting":
        invitations = dict(
            db.exec(
                select(MatchMembership.team_id, MatchMembership.invited).where(
                    MatchMembership.match_id == match.id,
                    MatchMembership.role == "participant",
                )
            ).all()
        )
        players = [
            {**player, "invited": invitations.get(player["id"], False)}
            for player in players
        ]

    revisions = (
        dict(
            db.exec(
                select(AccountPhoto.team_id, AccountPhoto.revision).where(
                    AccountPhoto.team_id.in_([player["id"] for player in players])
                )
            ).all()
        )
        if players
        else {}
    )
    players = [
        {
            **player,
            **(
                {
                    "photo_url": (
                        f"/api/matches/{match.id}/teams/{player['id']}"
                        f"/photo?v={revisions[player['id']]}"
                    )
                }
                if player["id"] in revisions
                else {}
            ),
        }
        for player in players
    ]

    role = "spectator"
    if account.role == "organizer" and team_id == match.organizer_team_id:
        role = "organizer"
    elif account.role == "participant" and any(
        player["id"] == team_id for player in players
    ):
        role = "participant"

    organizer = db.get(Team, match.organizer_team_id)
    assert organizer is not None
    preparing = match.status == "preparing" and round_data is not None
    allowed = controller_types(match)
    ready = (
        versions.round_versions(db, match.id, allowed)
        if role == "organizer" and match.status in ("preparing", "preparation_paused")
        else {}
    )
    schedule = round_schedule(match)
    results = db.exec(
        select(MatchRoundResult)
        .where(
            MatchRoundResult.match_id == match.id,
            MatchRoundResult.number < match.round_number,
        )
        .order_by(MatchRoundResult.number)
    )
    archived = [
        {
            "number": result.number,
            "arena": arena_view(decode_state(result.game["state"])),
            **{
                key: result.game.get(key, default)
                for key, default in (
                    ("first_replay_tick", None),
                    ("finish_reason", None),
                    ("skipped", []),
                    ("version_names", {}),
                    ("snake_colors", {}),
                    ("snake_skins", {}),
                )
            },
        }
        for result in results
    ]
    arena = arena_view(decode_state(game_data["state"])) if modern else None
    _, draft = round_map(match)
    active_rules = round_rules(match)
    rules = MatchRules.model_validate(active_rules or {})
    completed = [entry["arena"] for entry in archived]
    if arena and match.status in ("break", "finished"):
        completed.append(arena)
    played = sum(entry["finish_reason"] is None for entry in archived)
    if (
        match.status in ("break", "finished")
        and round_data
        and not game_data.get("finish_reason")
    ):
        played += 1
    return {
        **summarize(match, len(players), played),
        "rules": rules.model_dump(),
        "standings": standings(players, completed, rules) if rules.championship else [],
        "algorithm_sample": game_data.get("samples", {}).get(str(team_id))
        if role == "participant"
        else None,
        "organizer": {"id": organizer.id, "name": organizer.name},
        "participants": players,
        "allowed_controller_types": allowed,
        "ready_team_ids": [player["id"] for player in players if player["id"] in ready],
        "my_role": role,
        "my_team_id": team_id,
        "minimum_players": MINIMUM_PLAYERS,
        "countdown_remaining_seconds": game_data.get("countdown_remaining_seconds"),
        "starts_at": round_data.next_at
        if match.status == "countdown"
        and round_data
        and game_data.get("countdown_remaining_seconds") is None
        else None,
        "server_time": time(),
        "round_started_at": game_data.get("started_at"),
        "tick_duration_ms": rules.duration(arena["tick"] if arena else 0)
        if active_rules
        else game.TICK_SECONDS * 1000,
        "preparation_minutes": schedule[
            match.round_number - (0 if match.status == "break" else 1)
        ]["preparation_minutes"],
        "round_schedule": [
            {k: v for k, v in entry.items() if k != "map_draft"} for entry in schedule
        ],
        "round_results": archived,
        "break_remaining_seconds": game_data.get("break_remaining_seconds")
        if match.status == "break"
        else None,
        "break_ends_at": round_data.next_at
        if match.status == "break"
        and round_data
        and game_data.get("break_remaining_seconds") is None
        else None,
        "editable_map": {
            "draft": {key: value for key, value in draft.items() if key != "name"},
            "name": draft.get("name"),
            "arena": arena_view(materialize_map(MapDraft.model_validate(draft))),
        }
        if role == "organizer" and match.status in MAP_EDITABLE_STATUSES and draft
        else None,
        "tick_limit": match_tick_limit(match),
        "preparation_remaining_seconds": game_data.get("preparation_remaining_seconds"),
        "preparation_ends_at": round_data.next_at if preparing else None,
        "versions": versions.personal_versions(db, match.id, team_id)
        if preparing and role == "participant"
        else [],
        "game": game_data
        if match.status in ("running", "finished") and not modern
        else None,
        "arena": arena,
        "first_replay_tick": game_data.get("first_replay_tick"),
        "skipped": game_data.get("skipped", []),
        "finish_reason": game_data.get("finish_reason"),
        "version_names": game_data.get("version_names", {}),
        "snake_colors": versions.round_colors(round_data, players)
        if preparing
        else game_data.get("snake_colors", {}),
        "snake_skins": game_data.get("snake_skins", {}),
        "algorithm_error": game_data.get("errors", {}).get(str(team_id)),
    }


def finished_players(
    round_data: MatchRound, preparation: MatchPreparation | None
) -> list[dict]:
    game_data = round_data.game
    if game_data.get("format") == versions.ROUND_FORMAT and preparation:
        return preparation.participants
    return [
        {"id": snake["team_id"], "name": snake["name"]}
        for snake in game_data.get("snakes", [])
    ]


def participants(db: Session, match_id: int) -> list[tuple[int, str]]:
    rows = db.exec(
        select(Team.id, Team.name)
        .join(MatchMembership, Team.id == MatchMembership.team_id)
        .where(
            MatchMembership.match_id == match_id,
            MatchMembership.role != "organizer_observer",
        )
        .order_by(Team.id)
    )
    return [(team_id, name) for team_id, name in rows]


def require_available(membership: MatchMembership | None):
    if membership is not None:
        raise MatchError(
            "active_match", "Ваша команда уже в матче.", membership.match_id
        )


def create_match(
    db: Session, team_id: int, data: CreateMatch, request_id: str
) -> tuple[int, bool]:
    require_role(db, team_id, "organizer")
    options = data.model_dump(mode="json")
    if data.rules and data.rules.accelerating:
        intervals = [data.rules.interval_ms]
        intervals.extend(
            entry.interval_ms
            for entry in data.round_schedule or []
            if entry.interval_ms
        )
        if data.rules.minimum_ms >= min(intervals):
            raise MatchError(
                "invalid_speed", "Для ускорения уменьшите конечный интервал."
            )
    options["board_size"] = validate_round_map(
        data.capacity, data.board_size, data.map_draft, None, 0
    )
    for number, entry in enumerate(data.round_schedule or [], 1):
        if entry.map_draft and entry.board_size:
            raise MatchError("invalid_map", f"Раунд {number}. Выберите одну карту.")
        if entry.map_draft or entry.board_size or entry.food:
            draft = None if entry.board_size else entry.map_draft or data.map_draft
            validate_round_map(
                data.capacity,
                entry.board_size or data.board_size,
                draft,
                entry.food,
                number,
            )
    previous = db.exec(
        select(Match).where(
            Match.organizer_team_id == team_id, Match.request_id == request_id
        )
    ).first()
    if previous is not None:
        stored = {key: getattr(previous, key) for key in options}
        if previous.rules is not None:
            stored["rules"] = MatchRules.model_validate(previous.rules).model_dump()
        if previous.round_schedule is not None:
            stored["round_schedule"] = [
                RoundScheduleEntry.model_validate(entry).model_dump(mode="json")
                for entry in previous.round_schedule
            ]
        if previous.map_draft is not None:
            stored["map_draft"] = MapDraft.model_validate(
                previous.map_draft
            ).model_dump(mode="json")
        stored["allowed_controller_types"] = list(controller_types(previous))
        if any(
            stored[key] != value
            for key, value in options.items()
            # У ранее сохранённых матчей название могло измениться.
            if key != "name"
        ):
            raise MatchError(
                "request_id_reused",
                "Эта попытка уже использована с другими настройками.",
            )
        assert previous.id is not None
        return previous.id, False

    match = Match(
        **options,
        organizer_team_id=team_id,
        organizer_role="organizer_observer",
        request_id=request_id,
        created_at=time(),
    )
    db.add(match)
    db.flush()
    assert match.id is not None
    return match.id, True


def update_match(db: Session, team_id: int, action: str, data: MatchTarget) -> bool:
    match_id = data.match_id
    match = require_match(db, match_id)
    membership = db.get(MatchMembership, team_id)
    is_member = membership is not None and membership.match_id == match_id

    if action == "join_match":
        require_role(db, team_id, "participant")
        if is_member:
            return False
        require_waiting(match)
        require_available(membership)
        if player_count(db, match_id) >= match.capacity:
            raise MatchError("match_full", "Все места в этом лобби заняты.")
        db.add(
            MatchMembership(
                team_id=team_id,
                match_id=match_id,
                role="participant",
                invited=data.invited,
            )
        )
    elif action == "leave_match":
        if team_id == match.organizer_team_id:
            raise MatchError("forbidden", "Организатор может закрыть лобби.")
        if not is_member:
            return False
        require_waiting(match)
        db.delete(membership)
    else:
        return organize(db, team_id, match, action)
    return True


def clear_memberships(db: Session, match_id: int):
    for member in db.exec(
        select(MatchMembership).where(MatchMembership.match_id == match_id)
    ):
        db.delete(member)


def begin_next_round(match: Match, pending: MatchRound, now: float):
    match.round_number += 1
    match.status = "preparing"
    pending.next_at = (
        now + 60 * round_schedule(match)[match.round_number - 1]["preparation_minutes"]
    )
    pending.game = {
        "snake_colors": pending.game.get("roster_colors", {}),
        "snake_skins": pending.game.get("roster_skins", {}),
    }


def complete_round(db: Session, match: Match, pending: MatchRound, now: float):
    schedule = round_schedule(match)
    if match.round_number < len(schedule):
        assert match.id is not None
        db.add(
            MatchRoundResult(
                match_id=match.id, number=match.round_number, game=pending.game
            )
        )
        break_minutes = schedule[match.round_number]["break_before_minutes"]
        if schedule[match.round_number - 1].get("pause_after"):
            match.status = "break"
            pending.game = {
                **pending.game,
                "break_remaining_seconds": 60 * break_minutes,
            }
            return None
        if break_minutes == 0:
            begin_next_round(match, pending, now)
        else:
            match.status = "break"
            pending.next_at = now + 60 * break_minutes
        return pending.next_at
    match.status = "finished"
    clear_memberships(db, pending.match_id)
    return None


def organize(db: Session, team_id: int, match: Match, action: str):
    if (
        team_id != match.organizer_team_id
        or db.get_one(Team, team_id).role != "organizer"
    ):
        raise MatchError("forbidden", "Действие доступно только организатору.")
    assert match.id is not None

    if action in ("next_round", "finish_match"):
        if match.status != "break":
            raise MatchError("no_break", "Действие доступно во время перерыва.")
        pending = db.get_one(MatchRound, match.id)
        if action == "next_round":
            begin_next_round(match, pending, time())
        else:
            match.status = "finished"
            clear_memberships(db, match.id)
    elif action == "start_preparation":
        require_waiting(match)
        players = participants(db, match.id)
        if len(players) < MINIMUM_PLAYERS:
            raise MatchError(
                "not_enough_players", "Для старта нужны минимум две команды."
            )
        match.status = "preparing"
        db.merge(
            MatchPreparation(
                match_id=match.id,
                participants=[{"id": id, "name": name} for id, name in players],
            )
        )
        db.add(
            MatchRound(
                match_id=match.id,
                next_at=time() + 60 * round_schedule(match)[0]["preparation_minutes"],
                game={
                    "snake_colors": dict(
                        zip(
                            (str(id) for id, _ in players),
                            sample(versions.TEAM_COLORS, len(players)),
                        )
                    )
                },
            )
        )
    elif action in ("pause_preparation", "start_match_early"):
        pending = db.get(MatchRound, match.id)
        now = time()
        if match.status != "preparing" or pending is None or pending.next_at <= now:
            raise MatchError("no_preparation", "Сейчас нет активной подготовки.")
        if action == "start_match_early":
            pending.next_at = now
        else:
            match.status = "preparation_paused"
            pending.game = {
                **pending.game,
                "preparation_remaining_seconds": pending.next_at - now,
            }
    elif action == "resume_preparation":
        pending = db.get(MatchRound, match.id)
        if match.status != "preparation_paused" or pending is None:
            raise MatchError("no_paused_preparation", "Подготовка не на паузе.")
        game_data = dict(pending.game)
        pending.next_at = time() + game_data.pop("preparation_remaining_seconds")
        pending.game = game_data
        match.status = "preparing"
    elif action in ("cancel_countdown", "resume_countdown"):
        if match.status != "countdown":
            raise MatchError("no_countdown", "Сейчас нет активного отсчёта.")
        pending = db.get_one(MatchRound, match.id)
        game_data = dict(pending.game)
        remaining = game_data.get("countdown_remaining_seconds")
        if action == "cancel_countdown":
            if remaining is not None:
                return False
            remaining = pending.next_at - time()
            if remaining <= 0:
                raise MatchError("no_countdown", "Отсчёт уже завершён.")
            game_data["countdown_remaining_seconds"] = remaining
        else:
            if remaining is None:
                return False
            pending.next_at = time() + remaining
            game_data.pop("countdown_remaining_seconds")
        pending.game = game_data
    elif action == "close_match":
        if match.status == "closed":
            return False
        if match.status == "finished":
            raise MatchError("match_finished", "Матч уже завершён.")
        if match.status == "waiting":
            db.merge(
                MatchPreparation(
                    match_id=match.id,
                    participants=[
                        {"id": player_id, "name": name}
                        for player_id, name in participants(db, match.id)
                    ],
                )
            )
        match.status = "closed"
        round_data = db.get(MatchRound, match.id)
        if round_data is not None:
            db.delete(round_data)
        db.execute(delete(MatchFrame).where(MatchFrame.match_id == match.id))
        clear_memberships(db, match.id)
    return True


def active_rounds(db: Session) -> list[tuple[int, float]]:
    return list(
        db.exec(
            select(MatchRound.match_id, MatchRound.next_at)
            .join(Match, Match.id == MatchRound.match_id)
            .where(
                Match.status.in_(("countdown", "preparing", "running", "break")),
                func.json_extract(MatchRound.game, "$.break_remaining_seconds").is_(
                    None
                ),
                func.json_extract(MatchRound.game, "$.countdown_remaining_seconds").is_(
                    None
                ),
            )
        )
    )


def advance_round(db: Session, match_id: int) -> tuple[float | None, bool, bool]:
    db.execute(text("BEGIN IMMEDIATE"))
    match = db.get_one(Match, match_id)
    round_data = db.get(MatchRound, match_id)
    if round_data is None or match.status not in (
        "countdown",
        "preparing",
        "running",
        "break",
    ):
        return None, False, False
    if round_data.game.get("break_remaining_seconds") is not None or (
        match.status == "countdown"
        and round_data.game.get("countdown_remaining_seconds") is not None
    ):
        return None, False, False
    now = time()
    if round_data.next_at > now:
        return round_data.next_at, False, False
    if match.status == "break":
        begin_next_round(match, round_data, now)
        db.commit()
        return round_data.next_at, True, True
    if match.status == "preparing":
        size, draft = round_map(match)
        running = versions.freeze(
            db,
            round_data,
            size,
            draft,
            capacity=match.capacity,
            food=round_schedule(match)[match.round_number - 1].get("food"),
            tick_limit=match_tick_limit(match),
            allowed=controller_types(match),
            rules=round_rules(match),
        )
        if running:
            match.status = "countdown"
            round_data.next_at = next_at = now + 3
        else:
            next_at = complete_round(db, match, round_data, now)
        db.commit()
        return next_at, True, True
    if round_data.game.get("format") == versions.ROUND_FORMAT:
        if match.status == "countdown":
            match.status = "running"
            state = decode_state(round_data.game["state"])
            record_frame(db, match_id, state, match.round_number)
            round_data.game = {
                **round_data.game,
                "started_at": now,
                "first_replay_tick": state.tick,
            }
            round_data.next_at = now
            db.commit()
            return now, True, True
        return now + game.TICK_SECONDS, False, False
    status_changed = match.status == "countdown"
    if status_changed:
        match.status = "running"
    else:
        state = game.restore_game(round_data.game)
        round_data.game, finished = game.advance(state, match.board_size, match_id)
        if finished:
            match.status = "finished"
            clear_memberships(db, match_id)
            db.commit()
            return None, True, True
    next_at = now + game.TICK_SECONDS
    round_data.next_at = next_at
    db.commit()
    return next_at, True, status_changed


def change_version(
    db: Session, team_id: int, data: SubmitVersion | SelectVersion, key: str
):
    match = require_match(db, data.match_id)
    if isinstance(data, SubmitVersion):
        previous = versions.find_request(db, data.match_id, team_id, key)
        if previous:
            link = db.get(NeuralVersion, previous.id)
            block = db.get(BlockVersion, previous.id)
            if (
                (block.program if block else None)
                != (
                    data.blocks.model_dump(exclude_defaults=True)
                    if data.blocks
                    else None
                )
                or (block is None and previous.source != (data.source or ""))
                or (link.model_id if link else None) != data.model_id
            ):
                raise MatchError(
                    "request_id_reused",
                    "Эта попытка уже использована с другим алгоритмом.",
                )
            return False
    membership = db.get(MatchMembership, team_id)
    if (
        membership is None
        or membership.match_id != data.match_id
        or membership.role == "organizer_observer"
    ):
        raise MatchError("forbidden", "Действие доступно только командам этого матча.")
    pending = db.get(MatchRound, data.match_id)
    now = time()
    if match.status != "preparing" or pending is None or pending.next_at <= now:
        raise MatchError("preparation_ended", "Подготовка завершена.")
    if isinstance(data, SubmitVersion):
        require_controller_type(match, data.kind)
        model = None
        if data.model_id is not None:
            model = owned_model(db, team_id, data.model_id)
            if model is None:
                raise MatchError("model_not_found", "Модель не найдена.")
        versions.submit(
            db,
            data.match_id,
            team_id,
            data.python_source(),
            key,
            now,
            model,
            data.blocks,
        )
        return True
    version = db.get(AlgorithmVersion, data.version_id)
    if (
        version is None
        or version.team_id != team_id
        or version.match_id != data.match_id
    ):
        raise MatchError("version_not_found", "Версия не найдена.")
    if isinstance(data, RenameVersion):
        version.name = data.name
    else:
        require_controller_type(
            match,
            versions.version_kind(db, version.id),
        )
        db.merge(
            AlgorithmSelection(
                match_id=data.match_id, team_id=team_id, version_id=data.version_id
            )
        )
    return True


def load_online_turn(db: Session, match_id: int):
    match = db.get_one(Match, match_id)
    rd = db.get(MatchRound, match_id)
    if (
        match.status != "running"
        or rd is None
        or rd.game.get("format") != versions.ROUND_FORMAT
        or rd.next_at > time()
    ):
        return None
    state = decode_state(rd.game["state"])
    sources = {
        s.id: versions.version_controller(db, rd.game["versions"][str(s.id)])
        for s in state.snakes
        if s.alive
    }
    return state, sources, rd.game["memories"]


def record_frame(
    db: Session, match_id: int, state: ArenaState, round_number: int, samples=None
):
    tick = (round_number - 1) * FRAME_STRIDE + state.tick
    arena = arena_view(state)
    if samples:
        arena["algorithm_samples"] = samples
    db.add(MatchFrame(match_id=match_id, tick=tick, arena=arena))


def replay_frames(
    db: Session, match_id: int, start: int, limit: int, round_number: int = 1
) -> list[dict]:
    offset = (round_number - 1) * FRAME_STRIDE
    if start >= FRAME_STRIDE:
        return []
    statement = (
        select(MatchFrame.arena)
        .where(
            MatchFrame.match_id == match_id,
            MatchFrame.tick >= offset + start,
            MatchFrame.tick < offset + FRAME_STRIDE,
        )
        .order_by(MatchFrame.tick)
        .limit(limit)
    )
    return [
        {key: value for key, value in frame.items() if key != "algorithm_samples"}
        for frame in db.exec(statement)
    ]


def round_statistics(db: Session, match_id: int, round_number: int, team_id: int):
    offset = (round_number - 1) * FRAME_STRIDE
    sample = MatchFrame.arena["algorithm_samples"][str(team_id)]
    statement = (
        select(sample)
        .where(
            MatchFrame.match_id == match_id,
            MatchFrame.tick >= offset,
            MatchFrame.tick < offset + FRAME_STRIDE,
        )
        .order_by(MatchFrame.tick)
    )
    return [entry for entry in db.exec(statement) if entry is not None]


def save_online_turn(
    db: Session, match_id: int, previous_tick: int, turn, deadline: float
):
    db.execute(text("BEGIN IMMEDIATE"))
    match = db.get_one(Match, match_id)
    rd = db.get(MatchRound, match_id)
    if (
        match.status != "running"
        or rd is None
        or rd.game.get("format") != versions.ROUND_FORMAT
    ):
        return None, False, False
    if rd.game["state"]["tick"] != previous_tick:
        return rd.next_at, False, False
    state, memories, errors, *samples = turn
    replay_start = rd.game.get("first_replay_tick")
    if replay_start is None:
        record_frame(db, match_id, decode_state(rd.game["state"]), match.round_number)
        replay_start = previous_tick
    record_frame(
        db, match_id, state, match.round_number, samples[0] if samples else None
    )
    rd.game = {
        **rd.game,
        "first_replay_tick": replay_start,
        "state": encode_state(state),
        "memories": memories,
        "samples": samples[0] if samples else {},
        "errors": {**rd.game["errors"], **errors},
    }
    now = time()
    if state.finished:
        next_at = complete_round(db, match, rd, now)
    else:
        rd.next_at = next_at = (
            deadline
            if now - deadline
            < (
                state.rules.duration(previous_tick) / 1000
                if state.rules
                else game.TICK_SECONDS
            )
            else now
        )
    db.commit()
    return next_at, True, state.finished


def select_skin(db: Session, team_id: int, data: SelectSkin) -> bool:
    match = require_match(db, data.match_id)
    round_data = db.get(MatchRound, match.id)
    if (
        match.status != "preparing"
        or round_data is None
        or round_data.next_at <= time()
    ):
        raise MatchError(
            "preparation_ended", "Скин можно менять только во время подготовки."
        )
    membership = db.get(MatchMembership, team_id)
    if (
        membership is None
        or membership.match_id != match.id
        or membership.role == "organizer_observer"
    ):
        raise MatchError("forbidden", "Действие доступно только командам этого матча.")
    team = str(team_id)
    skins = dict(round_data.game.get("snake_skins", {}))
    if skins.get(team) == data.skin:
        return False
    if data.skin is None:
        skins.pop(team)
    else:
        skins[team] = data.skin
    round_data.game = {**round_data.game, "snake_skins": skins}
    return True


def managed_match(db: Session, team_id: int, match_id: int) -> Match:
    match = require_match(db, match_id)
    if (
        team_id != match.organizer_team_id
        or db.get_one(Team, team_id).role != "organizer"
    ):
        raise MatchError("forbidden", "Настройки доступны только организатору.")
    return match


def change_timer(db: Session, match: Match, data: ChangeTimer) -> float | None:
    if match.status != data.phase or match.round_number != data.round_number:
        raise MatchError("phase_changed", "Этап уже сменился.")
    pending = db.get_one(MatchRound, data.match_id)
    now = time()
    on_break = match.status == "break"
    key = "break_remaining_seconds" if on_break else "preparation_remaining_seconds"
    remaining = pending.game.get(key)
    paused = remaining is not None
    expected = remaining if paused else pending.next_at
    if expected != data.expected_seconds or (not paused and pending.next_at <= now):
        raise MatchError("timer_changed", "Время уже изменилось. Проверьте таймер.")
    if data.operation == "pause" and on_break and not paused:
        pending.game = {**pending.game, key: pending.next_at - now}
        return None
    if data.operation == "resume" and on_break and paused:
        if remaining == 0:
            begin_next_round(match, pending, now)
        else:
            pending.game = {k: v for k, v in pending.game.items() if k != key}
            pending.next_at = now + remaining
        return pending.next_at
    if data.minutes is None or not (
        data.operation == "add" or (on_break and data.operation == "set")
    ):
        raise MatchError("invalid_timer", "Проверьте действие и время.")
    seconds = data.minutes * 60
    if data.operation == "add":
        seconds += remaining if paused else pending.next_at - now
    if paused:
        pending.game = {**pending.game, key: seconds}
        return None
    pending.next_at = now + seconds
    return pending.next_at


def check_round_access(db: Session, match: Match, index: int):
    current = match.round_number - 1
    if match.status in ("finished", "closed") or not current <= index < len(
        round_schedule(match)
    ):
        raise MatchError(
            "round_settings_closed", "Этот раунд недоступен для изменения."
        )
    if index == current and match.status not in (
        "waiting",
        "preparing",
        "preparation_paused",
    ):
        raise MatchError("round_settings_closed", "Раунд уже начался.")
    if index == editable_index(match) and match.status in ("preparing", "break"):
        pending = db.get_one(MatchRound, match.id)
        if (
            pending.game.get("break_remaining_seconds") is None
            and pending.next_at <= time()
        ):
            raise MatchError("round_settings_closed", "Время настройки раунда истекло.")


def read_round_settings(db: Session, team_id: int, target: RoundTarget) -> dict:
    match = managed_match(db, team_id, target.match_id)
    index = target.round_number - 1
    check_round_access(db, match, index)
    entry = round_schedule(match)[index]
    size, draft = round_map(match, index)
    rules = MatchRules.model_validate(match.rules or {})
    return {
        "id": target.match_id,
        "settings": {
            "revision": entry.get("revision", 0),
            "preparation": entry["preparation_minutes"],
            "pause": entry.get("break_before_minutes") or 0,
            "interval": entry.get("interval_ms") or rules.interval_ms,
            "ticks": match_tick_limit(match, index),
            "map": {
                "draft": {key: value for key, value in draft.items() if key != "name"},
                "name": draft.get("name"),
                "arena": arena_view(materialize_map(MapDraft.model_validate(draft))),
            }
            if draft
            else size,
            "food": entry.get("food"),
        },
    }


def update_round_settings(db: Session, match: Match, data: UpdateRoundSettings):
    if data.round_number is None and match.status not in MAP_EDITABLE_STATUSES:
        raise MatchError("round_settings_closed", "Выберите предстоящий раунд.")
    index = data.round_number - 1 if data.round_number else editable_index(match)
    check_round_access(db, match, index)
    schedule = [dict(entry) for entry in round_schedule(match)]
    entry = schedule[index]
    if data.revision is not None and data.revision != entry.get("revision", 0):
        raise MatchError(
            "settings_changed", "Настройки уже изменились. Откройте раунд заново."
        )
    if (
        index == match.round_number - 1
        and match.status != "waiting"
        and any(
            value is not None
            for value in (data.tick_limit, data.preparation_minutes, data.interval_ms)
        )
    ):
        raise MatchError(
            "no_break",
            "Измените время будущего раунда во время перерыва или до подготовки.",
        )
    if data.break_before_minutes is not None and (
        index == 0
        or index < match.round_number
        or (match.status == "break" and index == match.round_number)
    ):
        raise MatchError("break_started", "Этот перерыв уже начался или отсутствует.")
    rules = MatchRules.model_validate(match.rules or {})
    if data.interval_ms and rules.accelerating and data.interval_ms <= rules.minimum_ms:
        raise MatchError(
            "invalid_speed", "Начальный интервал должен быть больше конечного."
        )
    if data.food is not None:
        entry["food"] = data.food.model_dump()
    validate_round_map(
        match.capacity,
        data.board_size,
        data.map_draft,
        FoodSettings.model_validate(entry["food"]) if entry.get("food") else None,
        index + 1,
    )
    entry.update(
        map_draft=data.map_draft.model_dump(mode="json") if data.map_draft else None,
        map_name=data.map_name,
        board_size=None if data.map_draft else data.board_size,
        revision=entry.get("revision", 0) + 1,
    )
    for field in (
        "tick_limit",
        "preparation_minutes",
        "interval_ms",
        "break_before_minutes",
    ):
        value = getattr(data, field)
        if value is not None:
            entry[field] = value
    match.round_schedule = schedule


def mutate(db: Session, team_id: int, action: str, payload: dict, key: str):
    model = {
        "create_match": CreateMatch,
        "submit_version": SubmitVersion,
        "select_version": SelectVersion,
        "select_skin": SelectSkin,
        "rename_version": RenameVersion,
        "update_round_settings": UpdateRoundSettings,
        "change_timer": ChangeTimer,
        "plan_pause": PlanPause,
    }.get(action, MatchTarget)
    data = model.model_validate(payload)
    db.execute(text("BEGIN IMMEDIATE"))
    if isinstance(data, (SubmitVersion, SelectVersion, SelectSkin)):
        require_role(db, team_id, "participant")
    if isinstance(data, CreateMatch):
        match_id, changed = create_match(db, team_id, data, key)
    else:
        match_id = data.match_id
        if isinstance(data, (SubmitVersion, SelectVersion)):
            changed = change_version(db, team_id, data, key)
        elif isinstance(data, (ChangeTimer, PlanPause, UpdateRoundSettings)):
            match = managed_match(db, team_id, match_id)
            if isinstance(data, ChangeTimer):
                next_at = change_timer(db, match, data)
                db.commit()
                return match_id, True, next_at
            if isinstance(data, PlanPause):
                schedule = [dict(entry) for entry in round_schedule(match)]
                if (
                    match.status
                    not in ("preparing", "preparation_paused", "countdown", "running")
                    or match.round_number != data.round_number
                    or data.round_number >= len(schedule)
                ):
                    raise MatchError(
                        "pause_closed", "Пауза после этого раунда недоступна."
                    )
                schedule[data.round_number - 1]["pause_after"] = data.enabled
                match.round_schedule = schedule
            else:
                update_round_settings(db, match, data)
            changed = True
        elif isinstance(data, SelectSkin):
            changed = select_skin(db, team_id, data)
        else:
            changed = update_match(db, team_id, action, data)
    next_at = None
    if action in (
        "start_preparation",
        "start_match_early",
        "resume_preparation",
        "next_round",
        "resume_countdown",
    ):
        next_at = db.get_one(MatchRound, match_id).next_at
    db.commit()
    return match_id, changed, next_at
