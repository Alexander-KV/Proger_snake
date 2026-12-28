from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from threading import Barrier
from time import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, create_engine
from starlette.websockets import WebSocketDisconnect

from backend import game
from backend.main import create_app
from backend.models import Match, MatchRound
from backend.training.maps import ArenaConfig, generate_map, reserved_start_cells

ORIGIN = {"origin": "http://testserver"}


def register(client, name, role="participant"):
    response = client.post(
        "/api/auth/register",
        json={"username": name, "name": name, "password": "pass", "role": role},
    )
    assert response.status_code == 201
    return {"cookie": f"session={response.cookies['session']}", **ORIGIN}


def send(socket, kind, payload, key=None):
    key = key or uuid4().hex
    socket.send_json({"type": kind, "request_id": key, "payload": payload})
    while True:
        response = socket.receive_json()
        if response.get("request_id") == key:
            return response


def create(socket, capacity=2, key=None):
    return send(
        socket,
        "create_match",
        {"capacity": capacity, "board_size": 24},
        key,
    )


def subscribe(socket, view, **params):
    result = send(socket, "subscribe", {"view": view, **params})
    assert result["type"] == "result"
    snapshot = socket.receive_json()
    assert snapshot["subscription_id"] == result["request_id"]
    return snapshot["payload"]


@pytest.fixture
def server(tmp_path):
    with TestClient(create_app(tmp_path / "matches.db")) as client:
        yield client


def test_socket_requires_session_and_origin(server):
    valid = register(server, "Team1")
    with (
        pytest.raises(WebSocketDisconnect),
        server.websocket_connect(
            "/api/ws", headers=valid | {"origin": "http://foreign.test"}
        ),
    ):
        pass
    with server.websocket_connect("/api/ws", headers=ORIGIN | {"cookie": ""}) as socket:
        assert socket.receive()["code"] == 1008
    with server.websocket_connect("/api/ws", headers=valid) as socket:
        assert subscribe(socket, "list") == {"current_match_id": None, "matches": []}


def test_snapshots_create_retry_join_leave_and_close(server):
    host = register(server, "Host", "organizer")
    player = register(server, "Player")
    with (
        server.websocket_connect("/api/ws", headers=host) as a,
        server.websocket_connect("/api/ws", headers=player) as b,
    ):
        assert subscribe(b, "list")["matches"] == []
        key = uuid4().hex
        match = create(a, key=key)["payload"]["id"]
        assert b.receive_json()["payload"]["matches"][0]["participant_count"] == 0
        assert create(a, key=key)["payload"]["id"] == match
        assert create(a, capacity=3, key=key)["code"] == "request_id_reused"
        assert subscribe(a, "lobby", match_id=match)["board_size"] == 24

        assert subscribe(b, "lobby", match_id=match)["my_role"] == "spectator"
        assert (
            send(b, "join_match", {"match_id": match, "invited": True})["payload"]["id"]
            == match
        )
        joined = a.receive_json()["payload"]
        assert joined["participant_count"] == 1
        assert joined["participants"][0]["invited"] is True
        assert send(b, "join_match", {"match_id": match})["payload"]["id"] == match
        assert subscribe(b, "lobby", match_id=match)["my_role"] == "participant"
        assert send(b, "close_match", {"match_id": match})["code"] == "forbidden"
        assert send(b, "leave_match", {"match_id": match})["type"] == "result"
        assert a.receive_json()["payload"]["participant_count"] == 0
        assert send(b, "join_match", {"match_id": match})["type"] == "result"
        assert (
            subscribe(b, "lobby", match_id=match)["participants"][0]["invited"] is False
        )
        assert send(a, "close_match", {"match_id": match})["type"] == "result"
        assert b.receive_json()["code"] == "match_closed"
        listing = subscribe(b, "list")
        assert listing["current_match_id"] is None
        assert [(row["id"], row["status"]) for row in listing["matches"]] == [
            (match, "closed")
        ]
        assert (
            server.get("/api/auth/me/matches", headers=player).json()["matches"][0][
                "status"
            ]
            == "closed"
        )


def test_last_slot_and_team_membership_are_atomic(server):
    headers = [register(server, "Host", "organizer")] + [
        register(server, f"Team{i}") for i in range(4)
    ]
    with ExitStack() as stack:
        sockets = [
            stack.enter_context(server.websocket_connect("/api/ws", headers=h))
            for h in headers
        ]
        first = create(sockets[0])["payload"]["id"]
        second = create(sockets[0])["payload"]["id"]

        assert send(sockets[1], "join_match", {"match_id": first})["type"] == "result"

        def race(*entries):
            barrier = Barrier(len(entries))

            def join(pair):
                socket, match = pair
                barrier.wait(3)
                return send(socket, "join_match", {"match_id": match}).get(
                    "code", "joined"
                )

            with ThreadPoolExecutor(len(entries)) as pool:
                return set(pool.map(join, entries))

        assert race((sockets[2], first), (sockets[3], first)) == {
            "joined",
            "match_full",
        }
        winner = next(
            s for s in sockets[2:4] if subscribe(s, "list")["current_match_id"] == first
        )
        winner_headers = headers[sockets.index(winner)]
        assert send(winner, "leave_match", {"match_id": first})["type"] == "result"
        other_tab = stack.enter_context(
            server.websocket_connect("/api/ws", headers=winner_headers)
        )
        assert race((winner, first), (other_tab, second)) == {"joined", "active_match"}


def test_reconnect_after_restart_gets_current_snapshot(tmp_path):
    path = tmp_path / "persistent.db"
    with TestClient(create_app(path)) as client:
        host = register(client, "Host", "organizer")
        guest = register(client, "Guest")
        with client.websocket_connect("/api/ws", headers=host) as socket:
            match = create(socket)["payload"]["id"]
        with client.websocket_connect("/api/ws", headers=guest) as socket:
            assert send(socket, "join_match", {"match_id": match})["type"] == "result"

    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=host) as socket,
    ):
        snapshot = subscribe(socket, "lobby", match_id=match)
        assert snapshot["participants"][0]["name"] == "Guest"


def test_socket_closes_on_logout(server):
    host = register(server, "Host", "organizer")
    with server.websocket_connect("/api/ws", headers=host) as socket:
        assert subscribe(socket, "list")["matches"] == []
        assert server.post("/api/auth/logout", headers=host).status_code == 204
        assert socket.receive()["code"] == 1008


def test_socket_closes_on_session_expiry(server, tmp_path):
    import sqlite3
    import time

    host = register(server, "Host", "organizer")
    with sqlite3.connect(tmp_path / "matches.db") as db:
        db.execute("UPDATE sessions SET expires = ?", (time.time() + 0.5,))

    with server.websocket_connect("/api/ws", headers=host) as socket:
        assert subscribe(socket, "list")["matches"] == []
        assert socket.receive()["code"] == 1008


def test_reconnect_after_logout_reports_invalid_session(server):
    team = register(server, "Team")
    assert server.post("/api/auth/logout", headers=team).status_code == 204

    with server.websocket_connect("/api/ws", headers=team) as socket:
        assert socket.receive()["code"] == 1008


def test_close_and_join_are_atomic(server):
    host = register(server, "Host", "organizer")
    guest = register(server, "Guest")
    with (
        server.websocket_connect("/api/ws", headers=host) as organizer,
        server.websocket_connect("/api/ws", headers=guest) as participant,
    ):
        match_id = create(organizer)["payload"]["id"]
        barrier = Barrier(2)

        def command(socket, action):
            barrier.wait(3)
            return send(socket, action, {"match_id": match_id})

        with ThreadPoolExecutor(2) as pool:
            closing = pool.submit(command, organizer, "close_match")
            joining = pool.submit(command, participant, "join_match")
            assert closing.result()["type"] == "result"
            joined = joining.result()
            assert joined["type"] == "result" or joined["code"] == "match_closed"
        listing = subscribe(participant, "list")
        assert listing["current_match_id"] is None
        assert [(row["id"], row["status"]) for row in listing["matches"]] == [
            (match_id, "closed")
        ]


def test_invalid_command_preserves_subscription(server):
    host = register(server, "Host", "organizer")
    with server.websocket_connect("/api/ws", headers=host) as socket:
        assert subscribe(socket, "list")["matches"] == []
        assert create(socket, capacity=101)["code"] == "invalid_request"
        match_id = create(socket)["payload"]["id"]
        updated = socket.receive_json()["payload"]
        assert updated["current_match_id"] is None
        assert updated["matches"][0]["id"] == match_id


def test_large_match_capacity_respects_map_size_and_starts_preparation(server):
    host = register(server, "Host", "organizer")
    with server.websocket_connect("/api/ws", headers=host) as organizer:
        assert (
            send(
                organizer,
                "create_match",
                {
                    "capacity": 9,
                    "board_size": 16,
                },
            )["code"]
            == "invalid_map"
        )
        created = send(organizer, "create_match", {"capacity": 100, "board_size": 100})
        match_id = created["payload"]["id"]
        for index in range(19):
            participant = register(server, f"Team{index}")
            with server.websocket_connect("/api/ws", headers=participant) as player:
                assert (
                    send(player, "join_match", {"match_id": match_id})["type"]
                    == "result"
                )
        assert (
            send(organizer, "start_preparation", {"match_id": match_id})["type"]
            == "result"
        )
        lobby = subscribe(organizer, "lobby", match_id=match_id)
        assert lobby["capacity"] == 100
        assert lobby["board_size"] == 100
        assert lobby["participant_count"] == 19
        assert len(set(lobby["snake_colors"].values())) == 19


def test_create_match_accepts_large_manual_map(server):
    host = register(server, "Host", "organizer")
    config = ArenaConfig(width=100, height=100, snake_count=100)
    state = generate_map(config, 12, empty=True)
    reserved = reserved_start_cells(state)
    objects = [
        {"cell": [x, y], "kind": "water"}
        for y in range(state.height)
        for x in range(state.width)
        if (x, y) not in reserved
    ]
    with server.websocket_connect("/api/ws", headers=host) as organizer:
        created = send(
            organizer,
            "create_match",
            {
                "capacity": 100,
                "map_draft": {
                    "config": config.model_dump(),
                    "seed": 12,
                    "random_starts": True,
                    "objects": objects,
                },
            },
        )
        lobby = subscribe(organizer, "lobby", match_id=created["payload"]["id"])
        assert lobby["capacity"] == 100
        assert lobby["board_size"] == 100


def test_organizer_starts_with_two_players_and_can_pause_and_resume_preparation(server):
    host = register(server, "Host", "organizer")
    player, other, viewer = [
        register(server, name) for name in ("Player", "Other", "Viewer")
    ]
    with (
        server.websocket_connect("/api/ws", headers=host) as a,
        server.websocket_connect("/api/ws", headers=player) as b,
        server.websocket_connect("/api/ws", headers=other) as c,
        server.websocket_connect("/api/ws", headers=viewer) as d,
    ):
        match = create(a, capacity=4)["payload"]["id"]
        target = {"match_id": match}
        start = target
        assert send(a, "start_preparation", start)["code"] == "not_enough_players"
        assert send(b, "join_match", target)["type"] == "result"
        assert send(b, "start_preparation", start)["code"] == "forbidden"
        assert subscribe(a, "lobby", **target)["minimum_players"] == 2
        assert subscribe(b, "lobby", **target)["status"] == "waiting"
        assert send(c, "join_match", target)["type"] == "result"
        assert b.receive_json()["payload"]["participant_count"] == 2

        assert send(a, "start_preparation", start)["type"] == "result"
        countdown = b.receive_json()["payload"]
        assert countdown["status"] == "preparing"
        assert countdown["preparation_ends_at"] > countdown["server_time"]
        assert subscribe(d, "lobby", **target)["my_role"] == "spectator"
        assert send(d, "join_match", target)["code"] == "match_not_waiting"
        assert send(b, "leave_match", target)["code"] == "match_not_waiting"
        assert send(b, "pause_preparation", target)["code"] == "forbidden"

        assert send(a, "pause_preparation", target)["type"] == "result"
        paused = b.receive_json()["payload"]
        assert paused["status"] == "preparation_paused"
        assert paused["preparation_ends_at"] is None
        assert paused["versions"] == []
        assert 590 < paused["preparation_remaining_seconds"] <= 600
        assert send(d, "join_match", target)["code"] == "match_not_waiting"
        assert send(b, "leave_match", target)["code"] == "match_not_waiting"
        assert (
            send(b, "submit_version", target | {"source": "code"})["code"]
            == "preparation_ended"
        )
        assert send(b, "resume_preparation", target)["code"] == "forbidden"
        assert send(a, "resume_preparation", target)["type"] == "result"
        resumed = b.receive_json()["payload"]
        assert resumed["status"] == "preparing"
        assert (
            abs(
                resumed["preparation_ends_at"]
                - resumed["server_time"]
                - paused["preparation_remaining_seconds"]
            )
            < 1
        )
        assert send(a, "close_match", target)["type"] == "result"
        listing = subscribe(b, "list")
        assert listing["current_match_id"] is None
        assert [row["status"] for row in listing["matches"]] == ["closed"]


def seed_legacy_round(path, match_id, status, delay=0):
    with Session(create_engine(f"sqlite:///{path}")) as db:
        match = db.get_one(Match, match_id)
        match.status = status
        db.add(
            MatchRound(
                match_id=match_id,
                next_at=time() + delay,
                game=game.new_game(
                    match.board_size, [(1, "Host"), (2, "Guest")], match_id
                ),
            )
        )
        db.commit()


def test_stopping_countdown_preserves_round_and_resumes_after_restart(tmp_path):
    from backend.matches import active_rounds, advance_round

    path = tmp_path / "countdown-pause.db"
    with TestClient(create_app(path)) as client:
        host = register(client, "Host", "organizer")
        guest = register(client, "Guest")
        with client.websocket_connect("/api/ws", headers=host) as organizer:
            match_id = create(organizer)["payload"]["id"]

    target = {"match_id": match_id}
    seed_legacy_round(path, match_id, "countdown", delay=60)
    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=host) as organizer,
        client.websocket_connect("/api/ws", headers=guest) as observer,
    ):
        before = subscribe(observer, "lobby", **target)
        assert before["starts_at"] is not None
        assert send(observer, "cancel_countdown", target)["code"] == "forbidden"
        assert send(organizer, "cancel_countdown", target)["type"] == "result"
        paused = observer.receive_json()["payload"]
        assert paused["status"] == "countdown"
        assert paused["starts_at"] is None
        remaining = paused["countdown_remaining_seconds"]
        assert 0 < remaining <= 60
        assert paused["round_number"] == before["round_number"]

    with Session(create_engine(f"sqlite:///{path}")) as db:
        pending = db.get_one(MatchRound, match_id)
        pending.next_at = time() - 1
        db.commit()
        assert active_rounds(db) == []
        assert advance_round(db, match_id) == (None, False, False)

    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=host) as organizer,
        client.websocket_connect("/api/ws", headers=guest) as observer,
    ):
        restored = subscribe(observer, "lobby", **target)
        assert restored["countdown_remaining_seconds"] == remaining
        assert restored["starts_at"] is None
        assert send(organizer, "resume_countdown", target)["type"] == "result"
        resumed = observer.receive_json()["payload"]
        assert resumed["round_number"] == before["round_number"]
        assert resumed["countdown_remaining_seconds"] is None
        assert resumed["starts_at"] - resumed["server_time"] == pytest.approx(
            remaining, abs=1
        )

    with Session(create_engine(f"sqlite:///{path}")) as db:
        pending = db.get_one(MatchRound, match_id)
        pending.next_at = time() - 1
        db.commit()
        assert advance_round(db, match_id)[1:] == (True, True)
        assert db.get_one(Match, match_id).status == "running"


@pytest.mark.parametrize("status", ["running", "countdown"])
def test_legacy_round_resumes_and_finishes_after_restart(tmp_path, monkeypatch, status):
    monkeypatch.setattr("backend.game.TICK_SECONDS", 0.01)
    monkeypatch.setattr("backend.game.MAX_TICKS", 3)
    path = tmp_path / "restart.db"
    with TestClient(create_app(path)) as client:
        host = register(client, "Host", "organizer")
        guest = register(client, "Guest")
        with (
            client.websocket_connect("/api/ws", headers=host) as a,
            client.websocket_connect("/api/ws", headers=guest) as b,
        ):
            match = create(a)["payload"]["id"]
            target = {"match_id": match}
            assert send(b, "join_match", target)["type"] == "result"

    seed_legacy_round(path, match, status, delay=0.1)
    with (
        TestClient(create_app(path)) as client,
        client.websocket_connect("/api/ws", headers=guest) as b,
    ):
        current = subscribe(b, "lobby", **target)
        if current["status"] == "countdown":
            current = b.receive_json()["payload"]
        while current["status"] != "finished":
            current = b.receive_json()["payload"]
        assert 0 < current["game"]["tick"] <= 3
        assert [snake["name"] for snake in current["game"]["snakes"]] == [
            "Host",
            "Guest",
        ]
        assert subscribe(b, "list")["current_match_id"] is None
        assert subscribe(b, "lobby", **target)["status"] == "finished"


def test_ping_returns_matching_response(server):
    headers = register(server, "TeamPing")
    key = uuid4().hex
    with server.websocket_connect("/api/ws", headers=headers) as socket:
        assert send(socket, "ping", {}, key) == {
            "type": "result",
            "request_id": key,
            "payload": {},
        }


def test_organizer_can_save_and_use_rectangular_map(server):
    host = register(server, "MapHost", "organizer")
    draft = {
        "config": {"width": 20, "height": 12, "snake_count": 2},
        "seed": 42,
        "objects": [{"cell": [10, 5], "kind": "water"}],
    }
    invalid_draft = {**draft, "objects": [{"cell": [3, 2], "kind": "water"}]}
    invalid = server.post(
        "/api/training/maps",
        headers=host,
        json={"name": "Река", "draft": invalid_draft},
    )
    assert invalid.status_code == 422
    saved = server.post(
        "/api/training/maps", headers=host, json={"name": "Река", "draft": draft}
    )
    assert saved.status_code == 201
    assert saved.json()["arena"]["water"] == [[10, 5]]
    map_id = saved.json()["id"]
    outsider = register(server, "OtherHost", "organizer")
    assert (
        server.delete(f"/api/training/maps/{map_id}", headers=outsider).status_code
        == 404
    )
    with server.websocket_connect("/api/ws", headers=host) as socket:
        request_id = uuid4().hex
        settings = {"capacity": 2, "map_draft": draft}
        match = send(socket, "create_match", settings, request_id)
        assert match["type"] == "result"
        assert (
            server.delete(f"/api/training/maps/{map_id}", headers=host).status_code
            == 204
        )
        assert (
            send(socket, "create_match", settings, request_id)["payload"]
            == match["payload"]
        )
        lobby = subscribe(socket, "lobby", match_id=match["payload"]["id"])
        assert (lobby["board_size"], lobby["board_height"]) == (20, 12)


def test_account_history_pages_include_archived_participation(server, tmp_path):
    from backend.models import MatchPreparation

    host = register(server, "HistoryHost", "organizer")
    player = register(server, "HistoryPlayer")
    another = register(server, "AnotherHost", "organizer")
    host_id = server.get("/api/auth/me", headers=host).json()["id"]
    player_id = server.get("/api/auth/me", headers=player).json()["id"]
    another_id = server.get("/api/auth/me", headers=another).json()["id"]

    with Session(create_engine(f"sqlite:///{tmp_path / 'matches.db'}")) as db:
        ids = []
        for number in range(12):
            match = Match(
                organizer_team_id=host_id,
                organizer_role="organizer_observer",
                capacity=2,
                board_size=24,
                status="finished",
                created_at=number,
                request_id=f"history-{number}",
            )
            db.add(match)
            db.flush()
            ids.append(match.id)
            db.add(
                MatchPreparation(
                    match_id=match.id,
                    participants=[{"id": player_id, "name": "HistoryPlayer"}],
                )
            )
        db.add(
            Match(
                organizer_team_id=another_id,
                organizer_role="organizer_observer",
                capacity=2,
                board_size=24,
                status="finished",
                created_at=99,
                request_id="other-history",
            )
        )
        db.commit()

    for identity in (host, player):
        first = server.get("/api/auth/me/matches", headers=identity).json()
        assert first["finished"] == first["total"] == 12
        assert [row["id"] for row in first["matches"]] == ids[::-1][:5]
        second = server.get(
            "/api/auth/me/matches",
            params={"before": first["next_before"]},
            headers=identity,
        ).json()
        assert [row["id"] for row in second["matches"]] == ids[::-1][5:10]
        third = server.get(
            "/api/auth/me/matches",
            params={"before": second["next_before"]},
            headers=identity,
        ).json()
        assert [row["id"] for row in third["matches"]] == ids[::-1][10:]
        assert third["next_before"] is None


def test_match_name_in_live_views_and_history(server):
    host = register(server, "NamingHost", "organizer")
    other = register(server, "OtherHost", "organizer")
    with (
        server.websocket_connect("/api/ws", headers=host) as organizer,
        server.websocket_connect("/api/ws", headers=other) as spectator,
    ):
        key = uuid4().hex
        options = {"name": "  Открытый кубок  ", "capacity": 2, "board_size": 24}
        match_id = send(organizer, "create_match", options, key)["payload"]["id"]
        assert subscribe(spectator, "list")["matches"][0]["name"] == "Открытый кубок"
        assert (
            subscribe(organizer, "lobby", match_id=match_id)["name"] == "Открытый кубок"
        )

        assert (
            send(
                organizer,
                "rename_match",
                {
                    "match_id": match_id,
                    "name": "Чемпионат 2026",
                },
            )["code"]
            == "invalid_request"
        )
        assert (
            send(organizer, "create_match", options | {"name": "ж" * 81})["code"]
            == "invalid_request"
        )
        assert (
            send(organizer, "create_match", options, key)["payload"]["id"] == match_id
        )
        history = server.get("/api/auth/me/matches", headers=host)
        assert history.json()["matches"][0]["name"] == "Открытый кубок"


@pytest.mark.parametrize(
    ("action", "status"),
    [("finish_match", "finished"), ("close_match", "closed")],
)
def test_incomplete_match_counts_only_played_rounds(server, tmp_path, action, status):
    from backend.models import MatchRoundResult

    host = register(server, "RoundHost", "organizer")
    target = {}
    with server.websocket_connect("/api/ws", headers=host) as organizer:
        result = send(
            organizer,
            "create_match",
            {
                "capacity": 2,
                "board_size": 24,
                "round_schedule": [
                    {"preparation_minutes": 10, "break_before_minutes": pause}
                    for pause in (None, 5, 5)
                ],
            },
        )
        target["match_id"] = match_id = result["payload"]["id"]

        with Session(create_engine(f"sqlite:///{tmp_path / 'matches.db'}")) as db:
            match = db.get_one(Match, match_id)
            match.status = "break"
            match.round_number = 2
            db.add(
                MatchRound(match_id=match_id, next_at=time() + 300, game={"snakes": []})
            )
            db.add_all(
                [
                    MatchRoundResult(
                        match_id=match_id,
                        number=1,
                        game={"finish_reason": "not_enough_algorithms"},
                    ),
                    MatchRoundResult(match_id=match_id, number=2, game={}),
                ]
            )
            db.commit()

        def assert_progress(row, expected_status):
            assert row["status"] == expected_status
            assert (row["played_rounds"], row["round_count"], row["round_number"]) == (
                1,
                3,
                2,
            )

        assert_progress(subscribe(organizer, "list")["matches"][0], "break")
        assert send(organizer, action, target)["type"] == "result"
        assert_progress(organizer.receive_json()["payload"]["matches"][0], status)
        history = server.get("/api/auth/me/matches", headers=host).json()
        assert_progress(history["matches"][0], status)


def test_match_serves_avatars_only_for_its_current_or_finished_roster(server, tmp_path):
    host = register(server, "Host", "organizer")
    player = register(server, "Player")
    photo = b"\xff\xd8\xfftest-photo\xff\xd9"
    uploaded = server.put(
        "/api/auth/me/photo",
        headers=player | {"content-type": "image/jpeg"},
        content=photo,
    )
    assert uploaded.status_code == 200
    team_id = uploaded.json()["id"]
    with (
        server.websocket_connect("/api/ws", headers=host) as organizer,
        server.websocket_connect("/api/ws", headers=player) as participant,
    ):
        match_id = create(organizer)["payload"]["id"]
        path = f"/api/matches/{match_id}/teams/{team_id}/photo"
        assert server.get(path, headers=host).status_code == 404
        assert (
            send(
                participant,
                "join_match",
                {
                    "match_id": match_id,
                    "invited": True,
                },
            )["type"]
            == "result"
        )
        team = subscribe(organizer, "lobby", match_id=match_id)["participants"][0]
        assert team["invited"]
        assert team["photo_url"].startswith(path + "?v=")
        assert server.get(path, headers={"cookie": ""}).status_code == 401
        result = server.get(team["photo_url"], headers=host)
        assert result.status_code == 200
        assert result.content == photo
        assert result.headers["content-type"] == "image/jpeg"
        assert (
            send(participant, "leave_match", {"match_id": match_id})["type"] == "result"
        )
        assert server.get(path, headers=host).status_code == 404

        with Session(create_engine(f"sqlite:///{tmp_path / 'matches.db'}")) as db:
            match = db.get_one(Match, match_id)
            match.status = "finished"
            db.add(
                MatchRound(
                    match_id=match_id,
                    next_at=time(),
                    game={
                        "snakes": [{"team_id": team_id, "name": "Player"}],
                    },
                )
            )
            db.commit()

        team = subscribe(organizer, "lobby", match_id=match_id)["participants"][0]
        assert team["photo_url"].startswith(path + "?v=")
        assert server.get(path, headers={"cookie": ""}).status_code == 401
        result = server.get(team["photo_url"], headers=host)
        assert result.status_code == 200
        assert result.content == photo


def test_saved_round_map_is_published_before_confirmation(server):
    host = register(server, "MapHost", "organizer")
    first = register(server, "MapTeamOne")
    second = register(server, "MapTeamTwo")
    draft = {
        "config": {"width": 24, "height": 20, "snake_count": 2},
        "seed": 42,
        "objects": [{"cell": [10, 5], "kind": "water"}],
    }
    saved = server.post(
        "/api/training/maps",
        headers=host,
        json={"name": "Карта чемпионата", "draft": draft},
    )
    assert saved.status_code == 201
    library = server.get("/api/training/maps?preview=true", headers=host)
    assert library.status_code == 200
    (selected,) = library.json()

    with (
        server.websocket_connect("/api/ws", headers=host) as organizer,
        server.websocket_connect("/api/ws", headers=first) as a,
        server.websocket_connect("/api/ws", headers=second) as b,
    ):
        target = {"match_id": create(organizer)["payload"]["id"]}
        for player in (a, b):
            assert send(player, "join_match", target)["type"] == "result"
        assert send(organizer, "start_preparation", target)["type"] == "result"
        before = subscribe(organizer, "lobby", **target)
        assert before["editable_map"] is None

        key = uuid4().hex
        organizer.send_json(
            {
                "type": "update_round_settings",
                "request_id": key,
                "payload": target
                | {"map_draft": selected["draft"], "map_name": selected["name"]},
            }
        )
        update = organizer.receive_json()
        assert update["type"] == "snapshot"
        confirmation = organizer.receive_json()
        assert confirmation["type"] == "result" and confirmation["request_id"] == key
        current = update["payload"]
        assert current["editable_map"]["name"] == selected["name"]
        assert current["editable_map"]["draft"] == selected["draft"]
        assert current["editable_map"]["arena"]["water"] == [[10, 5]]
        assert (current["board_size"], current["board_height"]) == (24, 20)
        assert current["preparation_ends_at"] == before["preparation_ends_at"]

    with server.websocket_connect("/api/ws", headers=host) as organizer:
        current = subscribe(organizer, "lobby", **target)
        assert current["editable_map"]["name"] == selected["name"]
        assert current["editable_map"]["draft"] == selected["draft"]
        assert (
            send(
                organizer,
                "update_round_settings",
                target | {"map_draft": None, "board_size": 24},
            )["type"]
            == "result"
        )
        assert subscribe(organizer, "lobby", **target)["editable_map"] is None
