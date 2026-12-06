from time import monotonic, sleep, time

from fastapi.testclient import TestClient
from sqlmodel import Session, create_engine

from backend.main import create_app
from backend.matches import Subscription, advance_round, snapshot
from backend.models import Match, MatchMembership, MatchRound
from backend.tests.test_matches import register, send, subscribe


def test_three_rounds_keep_versions_results_and_membership_across_restart(tmp_path):
    path = tmp_path / "championship.db"
    engine = create_engine(f"sqlite:///{path}")
    calls = []

    class Runner:
        async def decide_timed(self, source, state, memory, *, online):
            assert online
            player = state["self"]
            tick = state["tick"]
            calls.append((player["id"], source, tick, memory))
            direction = player["direction"]
            if tick == 2 and source in ("host-new", "guest-new"):
                direction = "UP"
            return direction, (memory or 0) + 1, 21 if player["id"] == 1 else 12

    runner = Runner()

    def app():
        return TestClient(create_app(path, executor=runner))

    def expire_preparation(id):
        with Session(engine) as db:
            assert db.get_one(Match, id).status == "preparing"
            db.get_one(MatchRound, id).next_at = 0
            db.commit()

    def wait_for_status(id, status):
        end = monotonic() + 8
        while monotonic() < end:
            with Session(engine) as db:
                match = db.get_one(Match, id)
                current = db.get_one(MatchRound, id)
                if match.status == status and current.next_at > 0:
                    return current.next_at
            sleep(0.03)
        raise AssertionError(f"Матч {id} не перешёл в состояние {status}")

    def submit(socket, target, source):
        assert (
            send(socket, "submit_version", {**target, "source": source})["type"]
            == "result"
        )

    def select(socket, target, number):
        view = subscribe(socket, "lobby", **target)
        version = next(
            item for item in view["versions"] if item["name"] == f"Версия #{number}"
        )
        assert (
            send(socket, "select_version", {**target, "version_id": version["id"]})[
                "type"
            ]
            == "result"
        )

    settings = {
        "organizer_role": "organizer_observer",
        "capacity": 3,
        "rules": {
            "mode": "survival",
            "tick_limit": 4,
            "tick_interval_ms": 300,
            "round_count": 3,
            "inter_round_minutes": 1,
        },
        "map_draft": {
            "config": {
                "width": 12,
                "height": 12,
                "snake_count": 3,
                "normal_refill_ticks": 0,
                "gold_refill_ticks": 0,
            },
            "seed": 31,
            "objects": [
                {"cell": [4, 2], "kind": "normal"},
                {"cell": [4, 1], "kind": "gold"},
                {"cell": [5, 2], "kind": "obstacle"},
                {"cell": [7, 9], "kind": "gold"},
                {"cell": [7, 8], "kind": "normal"},
            ],
        },
    }
    with app() as client:
        host, guest, absent, outsider = [
            register(client, name) for name in ("Host", "Guest", "Absent", "Outsider")
        ]
        organizer = register(client, "Organizer", "organizer")
        with (
            client.websocket_connect("/api/ws", headers=host) as a,
            client.websocket_connect("/api/ws", headers=guest) as b,
            client.websocket_connect("/api/ws", headers=absent) as c,
            client.websocket_connect("/api/ws", headers=organizer) as control,
        ):
            response = send(control, "create_match", settings)
            assert response["type"] == "result", response
            id = response["payload"]["id"]
            target = {"match_id": id}
            assert send(a, "join_match", target)["type"] == "result"
            assert send(b, "join_match", target)["type"] == "result"
            assert send(c, "join_match", target)["type"] == "result"
            lobby = subscribe(control, "lobby", **target)
            assert lobby["championship"]["round_count"] == 3
            assert lobby["championship"]["inter_round_minutes"] == 1
            assert (
                send(
                    control, "start_preparation", {**target, "preparation_minutes": 2}
                )["type"]
                == "result"
            )
            submit(a, target, "host-first")
            select(a, target, 1)
            submit(b, target, "guest-first")

    expire_preparation(id)
    with app() as client:
        with client.websocket_connect("/api/ws", headers=guest) as b:
            subscribe(b, "lobby", **target)
        # Команда вышла из сети. Состав и выбранный алгоритм остаются в раунде.
        deadline = wait_for_status(id, "preparing")
        assert 50 < deadline - time() <= 60
        with client.websocket_connect("/api/ws", headers=guest) as b:
            lobby = subscribe(b, "lobby", **target)
            assert lobby["preparation_ends_at"] == deadline
            series = lobby["championship"]
            assert series["round_number"] == 2
            assert series["rounds"][0]["winners"] == [2]
            assert series["rounds"][0]["skipped"] == [{"id": 3, "name": "Absent"}]
            assert series["rounds"][0]["algorithm_stats"]["avg_ms"] == 12
            assert subscribe(b, "list")["current_match_id"] == id

    # Перезапуск во время перерыва сохраняет дедлайн, архив и доступ к версиям.
    with app() as client, client.websocket_connect("/api/ws", headers=host) as a:
        lobby = subscribe(a, "lobby", **target)
        assert lobby["preparation_ends_at"] == deadline
        assert lobby["championship"]["rounds"][0]["algorithm_stats"]["avg_ms"] == 21
        assert send(a, "cancel_preparation", target)["type"] == "error"
        assert lobby["versions"][0]["selected"] is True
        submit(a, target, "host-new")
        select(a, target, 2)

    expire_preparation(id)
    with app() as client:
        wait_for_status(id, "preparing")
        with client.websocket_connect("/api/ws", headers=guest) as b:
            series = subscribe(b, "lobby", **target)["championship"]
            assert series["round_number"] == 3
            assert [item["winners"] for item in series["rounds"]] == [[2], [1]]
            assert series["rounds"][1]["version_names"] == {
                "1": "Версия #2",
                "2": "Версия #1",
            }
            submit(b, target, "guest-new")

    expire_preparation(id)
    with app() as client:
        wait_for_status(id, "finished")
        with client.websocket_connect("/api/ws", headers=absent) as c:
            final = subscribe(c, "lobby", **target)["championship"]
            assert [r["number"] for r in final["rounds"]] == [1, 2, 3]
            assert [r["winners"] for r in final["rounds"]] == [[2], [1], [1, 2]]
            assert final["rounds"][2]["version_names"] == {
                "1": "Версия #2",
                "2": "Версия #2",
            }
            assert all(r["algorithm_stats"] is None for r in final["rounds"])
            assert final["winners"] == [2]
            assert [
                (
                    r["id"],
                    r["place"],
                    r["points"],
                    r["score"],
                    r["wins"],
                    r["eliminations"],
                    r["skipped"],
                )
                for r in final["standings"]
            ] == [
                (2, 1, 7, 100, 2, 0, 0),
                (1, 2, 7, 90, 2, 1, 0),
                (3, None, 0, 0, 0, 0, 3),
            ]
        with client.websocket_connect("/api/ws", headers=outsider) as other:
            assert (
                send(other, "subscribe", {"view": "lobby", **target})["code"]
                == "forbidden"
            )

    with app() as client, client.websocket_connect("/api/ws", headers=absent) as c:
        assert subscribe(c, "lobby", **target)["championship"] == final
        with client.websocket_connect(
            "/api/ws/presentation", headers=organizer
        ) as viewer:
            public = subscribe(viewer, "presentation", **target)["championship"]
            assert public["standings"] == final["standings"]
            assert public["winners"] == final["winners"]
            assert public["rounds"][0]["results"] == final["rounds"][0]["results"]
            assert set(public["rounds"][0]) == {
                "number",
                "winners",
                "results",
                "skipped",
                "finish_reason",
            }
    with Session(engine) as db:
        assert all(db.get(MatchMembership, team) is None for team in (1, 2, 3, 5))
    assert [entry[1] for entry in calls if entry[0] == 1 and entry[2] == 0] == [
        "host-first",
        "host-new",
        "host-new",
    ]
    assert [entry[1] for entry in calls if entry[0] == 2 and entry[2] == 0] == [
        "guest-first",
        "guest-first",
        "guest-new",
    ]
    assert all(memory is None for _, _, tick, memory in calls if tick == 0)
    engine.dispose()


def test_underfilled_round_keeps_championship_open(tmp_path):
    path = tmp_path / "underfilled.db"
    with TestClient(create_app(path)) as client:
        host, guest = register(client, "Host"), register(client, "Guest")
        organizer = register(client, "Organizer", "organizer")
        with (
            client.websocket_connect("/api/ws", headers=host) as a,
            client.websocket_connect("/api/ws", headers=guest) as b,
            client.websocket_connect("/api/ws", headers=organizer) as control,
        ):
            result = send(
                control,
                "create_match",
                {
                    "organizer_role": "organizer_observer",
                    "capacity": 2,
                    "rules": {"round_count": 2, "inter_round_minutes": 1},
                },
            )
            id = result["payload"]["id"]
            target = {"match_id": id}
            assert send(a, "join_match", target)["type"] == "result"
            assert send(b, "join_match", target)["type"] == "result"
            assert (
                send(
                    control, "start_preparation", {**target, "preparation_minutes": 1}
                )["type"]
                == "result"
            )
            assert (
                send(a, "submit_version", {**target, "source": "host-only"})["type"]
                == "result"
            )

    engine = create_engine(f"sqlite:///{path}")
    with Session(engine) as db:
        db.get_one(MatchRound, id).next_at = 0
        db.commit()
        next_at, changed, status_changed = advance_round(db, id)
        assert changed and status_changed
        view = snapshot(db, 2, Subscription(view="lobby", **target))
        assert view["status"] == "preparing"
        assert view["preparation_ends_at"] == next_at
        series = view["championship"]
        assert series["round_number"] == 2
        first = series["rounds"][0]
        assert first["finish_reason"] == "not_enough_algorithms"
        assert first["results"] == first["winners"] == []
        assert [row["points"] for row in series["standings"]] == [0, 0]
        assert series["winners"] == []
    engine.dispose()
