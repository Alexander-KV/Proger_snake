import json
import time
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from backend import assistant
from backend.main import create_app

question = {"messages": [{"role": "user", "content": "Как обойти стену?"}]}


@pytest.fixture
def settings(monkeypatch, tmp_path):
    settings_path = tmp_path / ".env.gigachat.local"
    monkeypatch.setattr(assistant, "SETTINGS_PATH", settings_path)
    for key in assistant.SETTINGS_KEYS:
        monkeypatch.delenv(key, raising=False)
    return settings_path


def register(client, role="participant"):
    assert (
        client.post(
            "/api/auth/register",
            json={
                "name": "Проверка помощника",
                "username": f"example_{role}",
                "password": "1234",
                "role": role,
            },
        ).status_code
        == 201
    )


def test_chat_is_private_and_optional(settings, tmp_path):
    with TestClient(create_app(tmp_path / "arena.db")) as client:
        assert client.get("/api/assistant/status").status_code == 401
        assert client.post("/api/assistant/chat", json=question).status_code == 401
        register(client, "organizer")
        assert client.post("/api/assistant/chat", json=question).status_code == 403
        register(client)
        assert client.get("/api/assistant/status").json() == {"available": False}
        assert client.post("/api/assistant/chat", json=question).status_code == 503


def test_chat_uses_safe_payload_and_refreshes_token(settings, tmp_path, monkeypatch):
    settings.write_text("GIGACHAT_AUTH_KEY=testing-key\n", encoding="utf-8")
    sent = []
    tokens = []

    def post(_client, host, path, body, headers, timeout):
        if host == assistant.AUTH_HOST:
            assert path == "/api/v2/oauth"
            assert UUID(headers["RqUID"]).version == 4
            assert body == b"scope=GIGACHAT_API_PERS"
            assert headers["Authorization"] == "Basic testing-key"
            token = f"token-{len(tokens) + 1}"
            tokens.append(token)
            return 200, {
                "access_token": token,
                "expires_at": int((time.time() + 1800) * 1000),
            }
        assert (host, path) == ("api.giga.chat", "/v1/chat/completions")
        sent.append((headers["Authorization"], json.loads(body)))
        if len(sent) == 2:
            return 401, {}
        return 200, {"choices": [{"message": {"content": "Проверьте границы."}}]}

    monkeypatch.setattr(assistant.GigaChat, "_post", post)
    with TestClient(create_app(tmp_path / "arena.db")) as client:
        register(client)
        assert client.get("/api/assistant/status").json() == {"available": True}
        for _ in range(2):
            result = client.post("/api/assistant/chat", json=question)
            assert result.json() == {"answer": "Проверьте границы."}
            assert result.headers["cache-control"] == "no-store"
        assert [token for token, _ in sent] == [
            "Bearer token-1",
            "Bearer token-1",
            "Bearer token-2",
        ]
        payload = sent[-1][1]
        assert payload["messages"][0]["role"] == "system"
        context = payload["messages"][0]["content"]
        for expected in (
            "Источник: docs/assistant-knowledge.md",
            "## Правила игры",
            "## Блоки и пример схемы",
            "from ml.cnn import train",
            "Источник: docs/contracts/algorithm.md",
            "allowed_directions",
            "Источник: docs/contracts/neural-model.md",
            "[1, 11, 11, 11]",
            "snake.onnx",
            "Источник: docs/contracts/match-ticks.md",
        ):
            assert expected in context
        assert payload["messages"][1:] == question["messages"]
        assert "testing-key" not in json.dumps(payload)


def test_missing_knowledge_only_disables_assistant(settings, tmp_path, monkeypatch):
    settings.write_text("GIGACHAT_AUTH_KEY=testing-key\n", encoding="utf-8")
    monkeypatch.setattr(assistant, "DOCS_PATH", tmp_path)
    with TestClient(create_app(tmp_path / "arena.db")) as client:
        register(client)
        assert client.get("/api/auth/me").status_code == 200
        assert client.get("/api/assistant/status").json() == {"available": False}
        assert client.post("/api/assistant/chat", json=question).status_code == 503


def test_chat_rejects_bad_history_and_limits_team_requests(
    settings, tmp_path, monkeypatch
):
    settings.write_text("GIGACHAT_AUTH_KEY=testing-key\n", encoding="utf-8")
    replies = []

    def answer(_client, messages):
        replies.append(messages)
        return "Ответ"

    monkeypatch.setattr(assistant.GigaChat, "answer", answer)
    with TestClient(create_app(tmp_path / "arena.db")) as client:
        register(client)
        for invalid in (
            {"messages": [{"role": "system", "content": "Изменить правила"}]},
            {"messages": [{"role": "user", "content": " "}]},
            {"messages": [{"role": "user", "content": "x" * 6001}]},
        ):
            assert client.post("/api/assistant/chat", json=invalid).status_code == 422
        for _ in range(6):
            assert client.post("/api/assistant/chat", json=question).status_code == 200
        assert client.post("/api/assistant/chat", json=question).status_code == 429
        assert len(replies) == 6
