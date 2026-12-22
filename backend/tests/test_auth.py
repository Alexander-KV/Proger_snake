import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


def test_uvicorn_entrypoint():
    from fastapi import FastAPI
    from uvicorn.importer import import_from_string

    assert isinstance(import_from_string("backend.main:app"), FastAPI)


def test_registration_session_and_logout(tmp_path):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        response = client.post(
            "/api/auth/register",
            json={
                "username": "Snake_1",
                "name": "123",
                "password": "1234",
                "role": "participant",
            },
        )
        assert response.status_code == 201
        account = response.json()
        assert account["id"] > 0 and account["name"] == "123"
        assert client.get("/api/auth/me").json() == account
        assert client.post("/api/auth/logout").status_code == 204
        assert client.get("/api/auth/me").status_code == 401
        login = client.post(
            "/api/auth/login", json={"username": "snake_1", "password": "1234"}
        )
        assert login.status_code == 200 and login.json() == account


def test_validation_and_unique_username(tmp_path):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        assert (
            client.post(
                "/api/auth/register",
                json={
                    "username": "bad name",
                    "name": "123",
                    "password": "1234",
                    "role": "participant",
                },
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/auth/register",
                json={
                    "username": "snake",
                    "name": "bad-name",
                    "password": "1234",
                    "role": "participant",
                },
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/auth/register",
                json={
                    "username": "snake",
                    "name": "123",
                    "password": "1234",
                    "role": "participant",
                },
            ).status_code
            == 201
        )
        assert (
            client.post(
                "/api/auth/register",
                json={
                    "username": "SNAKE",
                    "name": "456",
                    "password": "1234",
                    "role": "participant",
                },
            ).status_code
            == 409
        )
        assert (
            client.post(
                "/api/auth/login", json={"username": "snake", "password": "wrong"}
            ).status_code
            == 401
        )


def test_username_length(tmp_path):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        data = {"name": "Команда", "password": "1234", "role": "participant"}
        assert (
            client.post(
                "/api/auth/register", json=data | {"username": "A" * 30}
            ).status_code
            == 201
        )
        assert (
            client.post(
                "/api/auth/register", json=data | {"username": "A" * 31}
            ).status_code
            == 422
        )


@pytest.mark.parametrize("role", ["participant", "organizer"])
def test_display_name_allowed_characters_and_length(tmp_path, role):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        for index, name in enumerate(
            ["Змейка_Ёж123", "ABC_123", "Я" * 50, "команда 1", "A  B"]
        ):
            response = client.post(
                "/api/auth/register",
                json={
                    "username": f"team{index}",
                    "name": name,
                    "password": "1234",
                    "role": role,
                },
            )
            assert response.status_code == 201
            assert response.json()["name"] == name
        for name in ["", "   ", "team-1", "é", "Я" * 51, "a\tb"]:
            response = client.post(
                "/api/auth/register",
                json={
                    "username": "invalid",
                    "name": name,
                    "password": "1234",
                    "role": role,
                },
            )
            assert response.status_code == 422


def test_origin_guard_accepts_same_origin_and_rejects_other_origins(tmp_path):
    with TestClient(
        create_app(tmp_path / "test.db"), base_url="http://localhost:5173"
    ) as client:
        data = {
            "username": "team",
            "name": "Команда",
            "password": "1234",
            "role": "participant",
        }
        assert (
            client.post(
                "/api/auth/register",
                json=data,
                headers={"Origin": "http://example.com"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/auth/register",
                json=data,
                headers={"Origin": "http://localhost:5173"},
            ).status_code
            == 201
        )


def test_existing_database_and_session_remain_usable(tmp_path):
    import hashlib
    import sqlite3
    import time

    from argon2 import PasswordHasher

    path = tmp_path / "existing.db"
    token = "existing-session-token"
    with sqlite3.connect(path) as db:
        db.executescript("""
            CREATE TABLE teams (id INTEGER PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL);
            CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id), expires REAL NOT NULL);
        """)
        db.execute(
            "INSERT INTO teams VALUES (?, ?, ?, ?)",
            (1, "OldTeam", "123", PasswordHasher().hash("pass")),
        )
        db.execute(
            "INSERT INTO sessions VALUES (?, ?, ?)",
            (hashlib.sha256(token.encode()).hexdigest(), 1, time.time() + 3600),
        )
    with TestClient(create_app(path)) as client:
        client.cookies.set("session", token)
        assert client.get("/api/auth/me").json() == {
            "id": 1,
            "username": "OldTeam",
            "name": "123",
            "role": "participant",
        }
        assert (
            client.post(
                "/api/auth/login", json={"username": "oldteam", "password": "pass"}
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/api/auth/register",
                json={
                    "username": "OLDTEAM",
                    "name": "456",
                    "password": "1234",
                    "role": "participant",
                },
            ).status_code
            == 409
        )


def test_local_proxy_separates_client_limits(tmp_path):
    with TestClient(
        create_app(tmp_path / "test.db"), client=("127.0.0.1", 12345)
    ) as client:
        data = {"username": "missing", "password": "wrong"}
        headers = {"X-Snake-Client-IP": "192.0.2.1"}
        for _ in range(20):
            assert (
                client.post("/api/auth/login", json=data, headers=headers).status_code
                == 401
            )
        assert (
            client.post("/api/auth/login", json=data, headers=headers).status_code
            == 429
        )
        assert (
            client.post(
                "/api/auth/login", json=data, headers={"X-Snake-Client-IP": "192.0.2.2"}
            ).status_code
            == 401
        )


def test_external_client_cannot_change_limit_with_proxy_header(tmp_path):
    with TestClient(
        create_app(tmp_path / "test.db"), client=("192.0.2.1", 12345)
    ) as client:
        data = {"username": "missing", "password": "wrong"}
        for index in range(20):
            assert (
                client.post(
                    "/api/auth/login",
                    json=data,
                    headers={"X-Snake-Client-IP": f"198.51.100.{index}"},
                ).status_code
                == 401
            )
        assert (
            client.post(
                "/api/auth/login",
                json=data,
                headers={"X-Snake-Client-IP": "198.51.100.99"},
            ).status_code
            == 429
        )


def test_invalid_proxy_address_uses_connection_limit(tmp_path):
    with TestClient(
        create_app(tmp_path / "test.db"), client=("127.0.0.1", 12345)
    ) as client:
        data = {"username": "missing", "password": "wrong"}
        for index in range(20):
            assert (
                client.post(
                    "/api/auth/login",
                    json=data,
                    headers={"X-Snake-Client-IP": f"invalid-{index}"},
                ).status_code
                == 401
            )
        assert client.post("/api/auth/login", json=data).status_code == 429


def test_ipv4_mapped_address_shares_ipv4_limit(tmp_path):
    with TestClient(create_app(tmp_path / "test.db"), client=("::1", 12345)) as client:
        data = {"username": "missing", "password": "wrong"}
        for _ in range(20):
            assert (
                client.post(
                    "/api/auth/login",
                    json=data,
                    headers={"X-Snake-Client-IP": "::ffff:192.0.2.1"},
                ).status_code
                == 401
            )
        assert (
            client.post(
                "/api/auth/login", json=data, headers={"X-Snake-Client-IP": "192.0.2.1"}
            ).status_code
            == 429
        )


def test_update_account_preserves_session_and_changes_login(tmp_path):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        profile = {"username": "new_login", "name": "Новое название"}
        assert client.put("/api/auth/me", json=profile).status_code == 401

        registration = {"name": "Змейка", "password": "1234", "role": "participant"}
        assert (
            client.post(
                "/api/auth/register", json=registration | {"username": "Taken"}
            ).status_code
            == 201
        )
        account = client.post(
            "/api/auth/register", json=registration | {"username": "old_login"}
        ).json()

        assert (
            client.put("/api/auth/me", json=profile | {"username": "tAKEN"}).status_code
            == 409
        )
        assert (
            client.put("/api/auth/me", json=profile | {"name": " "}).status_code == 422
        )
        assert client.get("/api/auth/me").json() == account

        response = client.put("/api/auth/me", json=profile)
        assert response.status_code == 200 and response.json() == account | profile
        assert client.get("/api/auth/me").json() == account | profile
        assert client.post("/api/auth/logout").status_code == 204
        assert (
            client.post(
                "/api/auth/login", json={"username": "old_login", "password": "1234"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/auth/login", json={"username": "NEW_LOGIN", "password": "1234"}
            ).json()
            == account | profile
        )


@pytest.mark.parametrize("role", ["organizer", "participant"])
def test_match_locks_account_identity(tmp_path, role):
    from sqlmodel import Session, create_engine

    from backend.models import Match, MatchMembership

    path = tmp_path / "test.db"
    with TestClient(create_app(path)) as client:
        credentials = {"name": "Имя", "password": "1234"}
        organizer = client.post(
            "/api/auth/register",
            json=credentials | {"username": "host", "role": "organizer"},
        ).json()
        account = organizer
        if role == "participant":
            account = client.post(
                "/api/auth/register",
                json=credentials | {"username": "team", "role": role},
            ).json()

        engine = create_engine(f"sqlite:///{path}")
        with Session(engine) as db:
            match = Match(
                organizer_team_id=organizer["id"],
                organizer_role="organizer_observer",
                capacity=2,
                board_size=24,
                created_at=1,
                request_id="identity-lock",
            )
            db.add(match)
            db.flush()
            if role == "participant":
                db.add(
                    MatchMembership(
                        team_id=account["id"], match_id=match.id, role="participant"
                    )
                )
            db.commit()
            profile = {"username": "new_login", "name": "Новое имя"}
            assert client.get("/api/auth/me").json() == account
            for status in (
                "preparing",
                "preparation_paused",
                "countdown",
                "running",
                "break",
            ):
                match.status = status
                db.add(match)
                db.commit()
                assert client.get("/api/auth/me").json() == account | {
                    "identity_locked": True
                }
                assert client.put("/api/auth/me", json=profile).status_code == 423

            match.status = "finished"
            db.add(match)
            db.commit()
            response = client.put("/api/auth/me", json=profile)
            assert response.status_code == 200
            assert response.json() == account | profile
        engine.dispose()
