import re
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import urlparse

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, field_validator
from sqlalchemy import inspect, text
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine, select

from backend.auth import find_session, session_key
from backend.match_socket import MatchSocket
from backend.models import AccountRole, AuthSession, Team
from backend.training.api import make_router
from backend.training.executor import Executor


class Login(BaseModel):
    username: str
    password: str


class Registration(Login):
    name: str
    role: AccountRole = "team"

    @field_validator("username")
    @classmethod
    def valid_username(cls, value):
        if not re.fullmatch(r"[A-Za-z0-9_]{1,15}", value):
            raise ValueError("Некорректный username")
        return value

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        value = value.strip()
        if not re.fullmatch(r"[A-Za-zА-Яа-яЁё0-9_ ]{1,15}", value):
            raise ValueError(
                "Название должно содержать до 15 русских или английских букв, цифр, пробелов и знаков подчёркивания"
            )
        return value

    @field_validator("password")
    @classmethod
    def valid_password(cls, value):
        if len(value) < 4:
            raise ValueError("Пароль должен содержать минимум 4 символа")
        return value


def create_app(db_path=Path("data/snake-arena.db"), *, executor=None):
    db_path = Path(db_path)
    hasher = PasswordHasher()
    attempts = defaultdict(deque)

    engine = create_engine(
        URL.create("sqlite", database=str(db_path)),
        connect_args={"timeout": 10, "check_same_thread": False},
    )

    @asynccontextmanager
    async def lifespan(_app):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        with engine.begin() as connection:
            connection.execute(text("BEGIN IMMEDIATE"))
            SQLModel.metadata.create_all(connection)
            if not any(
                column["name"] == "role"
                for column in inspect(connection).get_columns("teams")
            ):
                connection.execute(
                    text(
                        "ALTER TABLE teams ADD COLUMN role TEXT NOT NULL DEFAULT 'team'"
                    )
                )
        await matches.resume_rounds()
        try:
            yield
        finally:
            await matches.stop_rounds()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    executor = executor if executor is not None else Executor()
    matches = MatchSocket(engine, executor)
    app.include_router(make_router(engine, executor))
    app.include_router(matches.router)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host"):
                return Response(status_code=403)
            if request.url.path in ("/api/auth/login", "/api/auth/register"):
                key = request.client.host if request.client else "unknown"
                if key in ("127.0.0.1", "::1"):
                    forwarded = request.headers.get("x-snake-client-ip")
                    if forwarded:
                        try:
                            address = ip_address(forwarded)
                            key = str(getattr(address, "ipv4_mapped", None) or address)
                        except ValueError:
                            pass
                now = time.monotonic()
                queue = attempts[key]
                while queue and queue[0] < now - 60:
                    queue.popleft()
                if len(queue) >= 20:
                    return Response(status_code=429)
                queue.append(now)
        return await call_next(request)

    def set_session(db: Session, team_id: int, response: Response):
        token = secrets.token_urlsafe(32)
        db.add(
            AuthSession(
                token_hash=session_key(token),
                team_id=team_id,
                expires=time.time() + 604800,
            )
        )
        response.set_cookie(
            "session",
            token,
            max_age=604800,
            httponly=True,
            samesite="lax",
            secure=False,
            path="/",
        )

    def account_view(account: Team):
        return {
            "username": account.username,
            "name": account.name,
            "role": account.role,
        }

    @app.post("/api/auth/register", status_code=201)
    def register(data: Registration, response: Response):
        with Session(engine) as db:
            team = Team(
                username=data.username,
                name=data.name,
                password_hash=hasher.hash(data.password),
                role=data.role,
            )
            db.add(team)
            try:
                db.flush()
            except IntegrityError:
                db.rollback()
                raise HTTPException(409, "Username уже занят")
            assert team.id is not None
            set_session(db, team.id, response)
            account = account_view(team)
            db.commit()
        return account

    @app.post("/api/auth/login")
    def login(data: Login, response: Response):
        with Session(engine) as db:
            team = db.exec(select(Team).where(Team.username == data.username)).first()
            try:
                valid = team and hasher.verify(team.password_hash, data.password)
            except VerifyMismatchError:
                valid = False
            if not valid or team is None:
                raise HTTPException(401, "Неверный username или пароль")
            assert team.id is not None
            set_session(db, team.id, response)
            db.commit()
            return account_view(team)

    @app.get("/api/auth/me")
    def me(request: Request):
        token = request.cookies.get("session", "")
        with Session(engine) as db:
            identity = find_session(db, session_key(token))
            if identity is None:
                raise HTTPException(401, "Требуется вход")
            team, _ = identity
            return account_view(team)

    @app.post("/api/auth/logout", status_code=204)
    def logout(request: Request, response: Response, background: BackgroundTasks):
        key = session_key(request.cookies.get("session", ""))
        with Session(engine) as db:
            session = db.get(AuthSession, key)
            if session:
                db.delete(session)
                db.commit()
        background.add_task(matches.revoke, key)
        response.delete_cookie("session", path="/")

    return app


app = create_app()
