from time import monotonic, time
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StringConstraints,
    field_validator,
    model_validator,
)
from sqlalchemy import func, text
from sqlmodel import Session, select

from backend import game
from backend.championship import championship_standings
from backend.models import (
    AlgorithmSelection,
    AlgorithmVersion,
    ChampionshipRound,
    Match,
    MatchBoard,
    MatchMembership,
    MatchPreparation,
    MatchRound,
    Team,
)
from backend.training import versions
from backend.training.maps import (
    BoardConfig,
    MapDraft,
    board_from_map,
    map_object_counts,
    materialize_map,
)
from backend.training.protocol import SOURCE_LIMIT
from backend.training.runs import update_decision_stats
from backend.training.saved_maps import owned_map
from backend.training.state import (
    DEFAULT_TICK_LIMIT,
    ArenaMode,
    ArenaState,
    TickLimit,
    arena_view,
    decode_state,
    encode_state,
)

MINIMUM_PLAYERS = 2
TICK_INTERVALS_MS = (1000, 750, 500, 300)
SPEED_FIELDS = {"tick_interval_ms", "min_tick_interval_ms", "acceleration_period_ticks"}
CHAMPIONSHIP_FIELDS = {"round_count", "inter_round_minutes"}

MatchId = Annotated[StrictInt, Field(gt=0, le=2**63 - 1)]


class MatchRules(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    mode: ArenaMode = "survival"
    speed_profile: Literal["constant", "accelerating"] = "constant"
    tick_limit: TickLimit = DEFAULT_TICK_LIMIT
    tick_interval_ms: int = 500
    min_tick_interval_ms: int = 300
    acceleration_period_ticks: Annotated[int, Field(ge=1, le=1000)] = 30
    round_count: Annotated[int, Field(ge=1, le=5)] = 1
    inter_round_minutes: Annotated[int, Field(ge=1, le=120)] = 5

    @field_validator("tick_interval_ms", "min_tick_interval_ms")
    @classmethod
    def supported_interval(cls, value):
        if value not in TICK_INTERVALS_MS:
            raise ValueError("Выберите интервал 1000, 750, 500 или 300 мс.")
        return value

    @model_validator(mode="after")
    def acceleration_bounds(self):
        if (
            self.speed_profile == "accelerating"
            and self.min_tick_interval_ms > self.tick_interval_ms
        ):
            raise ValueError("Минимальный интервал не может превышать начальный.")
        return self

    @property
    def has_speed_settings(self):
        return "tick_interval_ms" in self.model_fields_set

    @property
    def has_championship_settings(self):
        return not self.model_fields_set.isdisjoint(CHAMPIONSHIP_FIELDS)

    def interval_at(self, tick: int) -> int:
        if not self.has_speed_settings:
            return round(game.TICK_SECONDS * 1000)
        if self.speed_profile == "constant":
            return self.tick_interval_ms
        initial = TICK_INTERVALS_MS.index(self.tick_interval_ms)
        minimum = TICK_INTERVALS_MS.index(self.min_tick_interval_ms)
        return TICK_INTERVALS_MS[
            min(initial + tick // self.acceleration_period_ticks, minimum)
        ]


class CreateMatch(BaseModel):
    capacity: Literal[2, 3, 4]
    organizer_role: Literal["organizer_observer", "organizer_player"] = (
        "organizer_observer"
    )
    rules: MatchRules = Field(default_factory=MatchRules)
    board: BoardConfig | None = None
    board_size: Literal[16, 24, 32] | None = None
    map_id: MatchId | None = None
    map_draft: MapDraft | None = None

    @model_validator(mode="after")
    def one_board_format(self):
        if (
            sum(
                value is not None
                for value in (self.board, self.board_size, self.map_id, self.map_draft)
            )
            > 1
        ):
            raise ValueError("Укажите один формат настроек поля.")
        if self.map_draft is not None and "seed" not in self.map_draft.model_fields_set:
            raise ValueError("Укажите seed карты.")
        return self

    def board_config(self) -> BoardConfig:
        if self.board_size is not None:
            return BoardConfig(width=self.board_size, height=self.board_size)
        return self.board if self.board is not None else BoardConfig()


class MatchTarget(BaseModel):
    match_id: MatchId


class StartPreparation(MatchTarget):
    preparation_minutes: Annotated[StrictInt, Field(ge=1, le=120)]


class SubmitVersion(MatchTarget):
    source: str = Field(max_length=SOURCE_LIMIT)

    @field_validator("source")
    @classmethod
    def utf8(cls, value):
        if not value.strip() or len(value.encode()) > SOURCE_LIMIT:
            raise ValueError("Добавьте исходный код размером до 8000 байт.")
        return value


class SelectVersion(MatchTarget):
    version_id: MatchId


class RenameVersion(SelectVersion):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]


class Subscription(BaseModel):
    view: Literal["list", "lobby", "presentation"]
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


def saved_board(match: Match, stored: MatchBoard | None) -> BoardConfig:
    if stored is not None:
        return BoardConfig.model_validate(stored.config.get("board", stored.config))
    return BoardConfig(width=match.board_size, height=match.board_size)


def saved_rules(stored: MatchBoard | None) -> MatchRules:
    return MatchRules.model_validate(stored.config.get("rules", {}) if stored else {})


def summarize(match: Match, count: int, board: BoardConfig) -> dict:
    return {
        "id": match.id,
        "capacity": match.capacity,
        "board_size": match.board_size,
        "width": board.width,
        "height": board.height,
        "participant_count": count,
        "status": match.status,
    }


def championship_view(
    db: Session,
    match: Match,
    rules: MatchRules,
    players: list[dict],
    round_number: int,
    team_id: int | None,
) -> dict | None:
    if rules.round_count == 1:
        return None
    rounds = []
    for archived in db.exec(
        select(ChampionshipRound)
        .where(ChampionshipRound.match_id == match.id)
        .order_by(ChampionshipRound.round_number)
    ):
        result = archived.game
        row = {
            "number": archived.round_number,
            "winners": result["winners"],
            "results": result["results"],
            "skipped": result["skipped"],
            "finish_reason": result["finish_reason"],
        }
        if team_id is not None:
            row.update(
                {
                    "version_names": result["version_names"],
                    "algorithm_stats": result["decision_stats"].get(str(team_id)),
                    "algorithm_error": result["errors"].get(str(team_id)),
                }
            )
        rounds.append(row)
    standings, leaders = championship_standings(players, rounds)
    return {
        "round_count": rules.round_count,
        "round_number": round_number,
        "inter_round_minutes": rules.inter_round_minutes,
        "rounds": rounds,
        "standings": standings,
        "winners": leaders if match.status == "finished" else [],
    }


def snapshot(db: Session, team_id: int, view: Subscription) -> dict:
    membership = db.get(MatchMembership, team_id)
    if view.view == "list":
        counts = (
            select(MatchMembership.match_id, func.count().label("players"))
            .where(MatchMembership.role != "organizer_observer")
            .group_by(MatchMembership.match_id)
            .subquery()
        )
        rows = db.exec(
            select(Match, func.coalesce(counts.c.players, 0), MatchBoard)
            .outerjoin(counts, Match.id == counts.c.match_id)
            .outerjoin(MatchBoard, Match.id == MatchBoard.match_id)
            .where(Match.status.in_(("waiting", "preparing", "countdown", "running")))
            .order_by(Match.created_at.desc(), Match.id.desc())
        )
        return {
            "current_match_id": membership.match_id if membership else None,
            "matches": [
                summarize(match, count, saved_board(match, stored))
                for match, count, stored in rows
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
        players = (
            preparation.participants
            if modern and preparation
            else [
                {"id": snake["team_id"], "name": snake["name"]}
                for snake in game_data["snakes"]
            ]
        )
        if team_id == match.organizer_team_id:
            role = match.organizer_role
        elif any(player["id"] == team_id for player in players):
            role = "participant"
        else:
            raise MatchError("forbidden", "Матч доступен организатору и участникам.")
    elif membership is not None and membership.match_id == match.id:
        role = membership.role
        players = [
            {"id": player_id, "name": name}
            for player_id, name in participants(db, match.id)
        ]
    else:
        raise MatchError("forbidden", "Лобби доступно организатору и участникам.")

    organizer = db.get(Team, match.organizer_team_id)
    assert organizer is not None
    stored = db.get(MatchBoard, match.id)
    board = saved_board(match, stored)
    rules = saved_rules(stored)
    state = decode_state(game_data["state"]) if modern else None
    timing = game_data.get("timing", {})
    tempo = None
    if state is not None:
        tempo = {
            "target_interval_ms": rules.interval_at(state.tick),
            "actual_interval_ms": timing.get("actual_interval_ms"),
            "overloaded": timing.get("overloaded", False),
            "last_tick_at": timing.get("last_tick_at"),
            "next_tick_at": round_data.next_at if match.status == "running" else None,
        }
    preparing = match.status == "preparing" and round_data is not None
    show_settings = modern or not game_data or preparing
    excluded = set()
    if not rules.has_speed_settings:
        excluded.update(SPEED_FIELDS)
    if not rules.has_championship_settings:
        excluded.update(CHAMPIONSHIP_FIELDS)
    public = {
        **summarize(match, len(players), board),
        "participants": players,
        "starts_at": round_data.next_at
        if match.status == "countdown" and round_data
        else None,
        "server_time": time(),
        "preparation_ends_at": round_data.next_at if preparing else None,
        "arena": arena_view(state) if state is not None else None,
    }
    round_number = game_data.get("round_number", 1)
    legacy_game = (
        game_data if match.status in ("running", "finished") and not modern else None
    )
    if view.view == "presentation":
        return {
            **public,
            "mode": rules.mode,
            "tick_limit": game.MAX_TICKS
            if legacy_game is not None
            else rules.tick_limit,
            "tick_interval_ms": max(
                tempo["target_interval_ms"],
                (tempo["actual_interval_ms"] or 0) if tempo["overloaded"] else 0,
            )
            if tempo
            else None,
            "championship": championship_view(
                db, match, rules, players, round_number, None
            ),
            "game": {
                "tick": legacy_game["tick"],
                "food": legacy_game["food"],
                "winners": legacy_game["winners"],
                "snakes": [
                    {
                        key: snake[key]
                        for key in ("team_id", "name", "body", "alive", "score")
                    }
                    for snake in legacy_game["snakes"]
                ],
            }
            if legacy_game is not None
            else None,
        }
    return {
        **public,
        "board": board.model_dump() if show_settings else None,
        "rules": rules.model_dump(exclude=excluded) if show_settings else None,
        "tempo": tempo,
        "championship": championship_view(
            db, match, rules, players, round_number, team_id
        ),
        "map_name": stored.config.get("map_name") if stored else None,
        "organizer": {"id": organizer.id, "name": organizer.name},
        "organizer_role": match.organizer_role,
        "my_role": role,
        "my_team_id": team_id,
        "minimum_players": MINIMUM_PLAYERS,
        "versions": versions.personal_versions(db, match.id, team_id)
        if preparing and role != "organizer_observer"
        else [],
        "game": legacy_game,
        "skipped": game_data.get("skipped", []),
        "finish_reason": game_data.get("finish_reason"),
        "version_names": game_data.get("version_names", {}),
        "algorithm_error": game_data.get("errors", {}).get(str(team_id)),
        "algorithm_stats": game_data.get("decision_stats", {}).get(str(team_id)),
    }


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


def initial_board(
    db: Session, team_id: int, data: CreateMatch
) -> tuple[BoardConfig, dict]:
    try:
        if data.map_id is not None:
            row = owned_map(db, team_id, data.map_id)
            if row is None:
                raise MatchError("map_not_found", "Карта не найдена.")
            state = decode_state(row.data["state"])
            name = row.name
        elif data.map_draft is not None:
            state = materialize_map(data.map_draft)
            name = "Карта из редактора"
        else:
            board = data.board_config()
            map_object_counts(board, board.width * board.height - 3 * data.capacity)
            return board, {"board": board.model_dump()}

        board = board_from_map(state)
        if len(state.snakes) < data.capacity:
            raise ValueError(
                f"На карте предусмотрено {len(state.snakes)} стартовых мест."
            )
        return board, {
            "board": board.model_dump(),
            "layout": encode_state(state),
            "map_id": data.map_id,
            "map_name": name,
        }
    except ValueError as exc:
        raise MatchError("invalid_request", str(exc)) from exc


def same_board_request(
    match: Match, stored: MatchBoard | None, data: CreateMatch
) -> bool:
    config = stored.config if stored is not None else {}
    if data.map_id is not None:
        return config.get("map_id") == data.map_id
    if data.map_draft is not None:
        if config.get("map_id") is not None or "layout" not in config:
            return False
        try:
            return materialize_map(data.map_draft) == decode_state(config["layout"])
        except ValueError:
            return False
    return "layout" not in config and saved_board(match, stored) == data.board_config()


def create_match(
    db: Session, team_id: int, data: CreateMatch, request_id: str
) -> tuple[int, bool]:
    previous = db.exec(
        select(Match).where(
            Match.organizer_team_id == team_id, Match.request_id == request_id
        )
    ).first()
    if previous is not None:
        stored = db.get(MatchBoard, previous.id)
        if (
            previous.capacity != data.capacity
            or previous.organizer_role != data.organizer_role
            or saved_rules(stored) != data.rules
            or not same_board_request(previous, stored, data)
        ):
            raise MatchError(
                "request_id_reused",
                "Эта попытка уже использована с другими настройками.",
            )
        assert previous.id is not None
        return previous.id, False

    if db.get_one(Team, team_id).role != "organizer":
        raise MatchError("forbidden", "Создавать матчи может только организатор.")
    if data.organizer_role != "organizer_observer":
        raise MatchError("forbidden", "Организатор может только наблюдать за матчем.")
    require_available(db.get(MatchMembership, team_id))
    board, config = initial_board(db, team_id, data)
    match = Match(
        capacity=data.capacity,
        board_size=board.width,
        organizer_role=data.organizer_role,
        organizer_team_id=team_id,
        request_id=request_id,
        created_at=time(),
    )
    db.add(match)
    db.flush()
    assert match.id is not None
    rules = data.rules.model_dump(
        exclude=None if data.rules.has_championship_settings else CHAMPIONSHIP_FIELDS
    )
    db.add(MatchBoard(match_id=match.id, config={**config, "rules": rules}))
    db.add(
        MatchMembership(team_id=team_id, match_id=match.id, role=data.organizer_role)
    )
    return match.id, True


def update_match(db: Session, team_id: int, action: str, data: MatchTarget) -> bool:
    match_id = data.match_id
    match = require_match(db, match_id)
    membership = db.get(MatchMembership, team_id)
    is_member = membership is not None and membership.match_id == match_id

    if action == "join_match":
        if db.get_one(Team, team_id).role != "team":
            raise MatchError("forbidden", "Место игрока может занять только команда.")
        if is_member:
            return False
        require_waiting(match)
        require_available(membership)
        if player_count(db, match_id) >= match.capacity:
            raise MatchError("match_full", "Все места в этом лобби заняты.")
        db.add(MatchMembership(team_id=team_id, match_id=match_id, role="participant"))
    elif action == "leave_match":
        if team_id == match.organizer_team_id:
            raise MatchError("forbidden", "Организатор может закрыть лобби.")
        if not is_member:
            return False
        require_waiting(match)
        db.delete(membership)
    else:
        return organize(db, team_id, match, action, data)
    return True


def clear_memberships(db: Session, match_id: int):
    for member in db.exec(
        select(MatchMembership).where(MatchMembership.match_id == match_id)
    ):
        db.delete(member)


def organize(db: Session, team_id: int, match: Match, action: str, data: MatchTarget):
    if team_id != match.organizer_team_id:
        raise MatchError("forbidden", "Действие доступно только организатору.")
    assert match.id is not None

    if action == "start_preparation":
        assert isinstance(data, StartPreparation)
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
                next_at=time() + 60 * data.preparation_minutes,
                game={},
            )
        )
    elif action == "cancel_preparation":
        pending = db.get(MatchRound, match.id)
        if match.status != "preparing" or pending is None or pending.next_at <= time():
            raise MatchError("no_preparation", "Сейчас нет активной подготовки.")
        if pending.game.get("round_number", 1) > 1:
            raise MatchError(
                "championship_break",
                "Для завершения чемпионата используйте отмену матча.",
            )
        match.status = "waiting"
        db.delete(pending)
    elif action == "cancel_countdown":
        if match.status != "countdown":
            raise MatchError("no_countdown", "Сейчас нет активного отсчёта.")
        match.status = "waiting"
        db.delete(db.get_one(MatchRound, match.id))
    elif action == "close_match":
        if match.status == "closed":
            return False
        if match.status == "finished":
            raise MatchError("match_finished", "Матч уже завершён.")
        match.status = "closed"
        round_data = db.get(MatchRound, match.id)
        if round_data is not None:
            db.delete(round_data)
        clear_memberships(db, match.id)
    return True


def active_rounds(db: Session) -> list[tuple[int, float]]:
    return list(
        db.exec(
            select(MatchRound.match_id, MatchRound.next_at)
            .join(Match, Match.id == MatchRound.match_id)
            .where(Match.status.in_(("countdown", "preparing", "running")))
        )
    )


def complete_round(
    db: Session,
    match: Match,
    round_data: MatchRound,
    rules: MatchRules,
    now: float,
    state: ArenaState | None = None,
) -> float | None:
    if rules.round_count > 1:
        game_data = round_data.game
        number = game_data.get("round_number", 1)
        if state is None:
            state = decode_state(game_data["state"])
        db.add(
            ChampionshipRound(
                match_id=round_data.match_id,
                round_number=number,
                game={
                    "winners": state.winners,
                    "results": state.result_rows(),
                    "skipped": game_data["skipped"],
                    "versions": game_data["versions"],
                    "version_names": game_data["version_names"],
                    "finish_reason": game_data["finish_reason"],
                    "decision_stats": game_data.get("decision_stats", {}),
                    "errors": game_data["errors"],
                },
            )
        )
        if number < rules.round_count:
            match.status = "preparing"
            round_data.game = {"round_number": number + 1}
            round_data.next_at = now + 60 * rules.inter_round_minutes
            return round_data.next_at
    match.status = "finished"
    clear_memberships(db, round_data.match_id)
    return None


def advance_round(db: Session, match_id: int) -> tuple[float | None, bool, bool]:
    db.execute(text("BEGIN IMMEDIATE"))
    match = db.get_one(Match, match_id)
    round_data = db.get(MatchRound, match_id)
    if round_data is None or match.status not in ("countdown", "preparing", "running"):
        return None, False, False
    now = time()
    if round_data.next_at > now:
        return round_data.next_at, False, False
    if match.status == "preparing":
        stored = db.get(MatchBoard, match_id)
        board = saved_board(match, stored)
        rules = saved_rules(stored)
        layout = stored.config.get("layout") if stored else None
        running = versions.freeze(
            db,
            round_data,
            board,
            decode_state(layout) if layout is not None else None,
            mode=rules.mode,
            tick_limit=rules.tick_limit,
            championship=rules.round_count > 1,
        )
        round_data.next_at = now
        if running:
            match.status = "running"
            next_at = now
        else:
            next_at = complete_round(db, match, round_data, rules, now)
        db.commit()
        return next_at, True, True
    if round_data.game.get("format") == versions.ROUND_FORMAT:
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
            if previous.source != data.source:
                raise MatchError(
                    "request_id_reused",
                    "Эта попытка уже использована с другим исходником.",
                )
            return False
    membership = db.get(MatchMembership, team_id)
    if (
        membership is None
        or membership.match_id != data.match_id
        or membership.role == "organizer_observer"
    ):
        raise MatchError("forbidden", "Действие доступно только команде-участнице.")
    pending = db.get(MatchRound, data.match_id)
    now = time()
    if match.status != "preparing" or pending is None or pending.next_at <= now:
        raise MatchError("preparation_ended", "Подготовка завершена.")
    if isinstance(data, SubmitVersion):
        versions.submit(db, data.match_id, team_id, data.source, key, now)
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
        db.merge(
            AlgorithmSelection(
                match_id=data.match_id, team_id=team_id, version_id=data.version_id
            )
        )
    return True


def load_online_turn(db: Session, match_id: int, *, include_round_number: bool = False):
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
        s.id: db.get_one(AlgorithmVersion, rd.game["versions"][str(s.id)]).source
        for s in state.snakes
        if s.alive
    }
    job = (state, sources, rd.game["memories"])
    return (*job, rd.game.get("round_number", 1)) if include_round_number else job


def save_online_turn(
    db: Session,
    match_id: int,
    previous_tick: int,
    turn,
    *,
    started_at: float | None = None,
    previous_completed_at: float | None = None,
    durations: dict[str, float] | None = None,
    round_number: int | None = None,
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
    if rd.game["state"]["tick"] != previous_tick or (
        round_number is not None and rd.game.get("round_number", 1) != round_number
    ):
        return rd.next_at, False, False
    state, memories, errors = turn
    rules = saved_rules(db.get(MatchBoard, match_id))
    next_interval = rules.interval_at(state.tick)
    previous_interval = rules.interval_at(previous_tick)
    decision_stats = update_decision_stats(
        rd.game.get("decision_stats", {}),
        memories,
        errors,
        durations or {},
        previous_tick,
    )
    encoded_state = encode_state(state)
    now = time()
    completed_at = monotonic()
    elapsed = 0 if started_at is None else completed_at - started_at
    actual_ms = (
        None
        if previous_completed_at is None
        else round((completed_at - previous_completed_at) * 1000, 1)
    )
    # Замер относится к прежней цели. Смена скорости сама по себе не означает отставание.
    overloaded = elapsed * 1000 > next_interval or (
        actual_ms is not None and actual_ms > previous_interval * 1.1
    )
    delay = (
        max(0, next_interval / 1000 - elapsed)
        if rules.has_speed_settings
        else game.TICK_SECONDS
    )
    rd.game = {
        **rd.game,
        "state": encoded_state,
        "memories": memories,
        "errors": {**rd.game["errors"], **errors},
        "decision_stats": decision_stats,
        "timing": {
            "actual_interval_ms": actual_ms,
            "overloaded": overloaded,
            "last_tick_at": now,
        },
    }
    rd.next_at = now + delay
    next_at = (
        complete_round(db, match, rd, rules, now, state)
        if state.finished
        else rd.next_at
    )
    db.commit()
    return next_at, True, state.finished


def mutate(db: Session, team_id: int, action: str, payload: dict, key: str):
    model = {
        "create_match": CreateMatch,
        "start_preparation": StartPreparation,
        "submit_version": SubmitVersion,
        "select_version": SelectVersion,
        "rename_version": RenameVersion,
    }.get(action, MatchTarget)
    data = model.model_validate(payload)
    db.execute(text("BEGIN IMMEDIATE"))
    if isinstance(data, CreateMatch):
        match_id, changed = create_match(db, team_id, data, key)
    else:
        match_id = data.match_id
        if isinstance(data, (SubmitVersion, SelectVersion)):
            changed = change_version(db, team_id, data, key)
        else:
            changed = update_match(db, team_id, action, data)
    next_at = None
    if action == "start_preparation":
        next_at = db.get_one(MatchRound, match_id).next_at
    db.commit()
    return match_id, changed, next_at
