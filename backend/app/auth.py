"""Accounts for Fairmile: sign-up, sign-in, roles, saved cars and valuation history.

Authentication
  - Passwords are hashed with PBKDF2-SHA256 (240,000 rounds, random salt per user). Plain passwords are never stored.
  - Signing in returns a bearer token (a JWT signed with HMAC-SHA256) that lasts 7 days.
  - Each user has a token_version. Changing the password or signing out everywhere bumps it,
    which instantly invalidates every older token.
  - Repeated wrong passwords for one email are throttled (5 tries per 10 minutes).

Authorization
  - Two roles: "user" and "admin". Every protected route checks the role on the server.
    The frontend hides admin links, but that is only for convenience.
  - Users can only see and change their own saved cars and valuations.
  - Admins can list users, change roles, disable or delete accounts. The last active admin
    can never be demoted, disabled or deleted, so the site can't lock itself out.

Storage is a single SQLite file (FAIRMILE_DB, default backend/data/fairmile.db).
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

_DEFAULT_DATA = Path("/tmp/fairmile") if os.environ.get("VERCEL") else Path(__file__).resolve().parents[1] / "data"
DATA = Path(os.environ.get("FAIRMILE_DATA", _DEFAULT_DATA))
DB_PATH = Path(os.environ.get("FAIRMILE_DB", DATA / "fairmile.db"))
TOKEN_DAYS = 7
PBKDF2_ROUNDS = 240_000
MAX_FAILS, FAIL_WINDOW = 5, 600
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_init_lock = threading.Lock()
_initialized_key = None


# ---------- storage ----------
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    last_login REAL
);
CREATE TABLE IF NOT EXISTS saved_cars (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    car_id INTEGER NOT NULL,
    created_at REAL NOT NULL,
    PRIMARY KEY (user_id, car_id)
);
CREATE TABLE IF NOT EXISTS valuations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    car TEXT NOT NULL,
    price REAL NOT NULL,
    low REAL NOT NULL,
    high REAL NOT NULL,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS valuations_user ON valuations(user_id, created_at);
"""

PG_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at DOUBLE PRECISION NOT NULL,
    last_login DOUBLE PRECISION
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower ON users (LOWER(email));
CREATE TABLE IF NOT EXISTS saved_cars (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    car_id BIGINT NOT NULL,
    created_at DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (user_id, car_id)
);
CREATE TABLE IF NOT EXISTS valuations (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    car TEXT NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    low DOUBLE PRECISION NOT NULL,
    high DOUBLE PRECISION NOT NULL,
    created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS valuations_user ON valuations(user_id, created_at);
"""


def _pg_url() -> str:
    return os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or ""


def _db_key() -> tuple[str, str]:
    return (_pg_url(), str(DB_PATH))


class _PgConn:
    """Thin adapter so queries written with sqlite `?` placeholders also run on PostgreSQL."""

    def __init__(self, raw):
        self.raw = raw

    def execute(self, sql: str, params=()):
        return self.raw.execute(sql.replace("?", "%s"), params)

    def executescript(self, sql: str):
        for stmt in sql.split(";"):
            s = stmt.strip()
            if s:
                self.raw.execute(s)


@contextmanager
def _open_raw():
    url = _pg_url()
    if url:
        import psycopg
        from psycopg.rows import dict_row

        con = psycopg.connect(url, row_factory=dict_row, prepare_threshold=None)
        try:
            yield _PgConn(con)
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()
    else:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(DB_PATH)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        try:
            yield con
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()


def _ensure_db():
    global _initialized_key
    key = _db_key()
    if _initialized_key == key:
        return
    with _init_lock:
        if _initialized_key != key:
            init_db()


@contextmanager
def db():
    _ensure_db()
    with _open_raw() as con:
        yield con


def insert_id(con, sql: str, params=()) -> int:
    if isinstance(con, _PgConn):
        return con.execute(f"{sql} RETURNING id", params).fetchone()["id"]
    return con.execute(sql, params).lastrowid


def init_db():
    global _initialized_key
    with _open_raw() as con:
        con.executescript(PG_SCHEMA if isinstance(con, _PgConn) else SCHEMA)
    seed_accounts()
    _initialized_key = _db_key()


def seed_accounts():
    """Creates accounts listed in FAIRMILE_SEED (default backend/data/seed_accounts.json) if they don't exist yet.

    The file is a list of {"email", "name", "password", "role"}. It is meant for local development only.
    """
    path = Path(os.environ.get("FAIRMILE_SEED", DATA / "seed_accounts.json"))
    if not path.exists():
        return
    for acc in json.loads(path.read_text(encoding="utf8")):
        with _open_raw() as con:
            if con.execute("SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)", (acc["email"],)).fetchone():
                continue
            con.execute(
                "INSERT INTO users (email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (acc["email"].strip().lower(), acc.get("name", acc["email"].split("@")[0]), hash_password(acc["password"]),
                 acc.get("role", "user"), time.time()),
            )


# ---------- passwords ----------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ROUNDS)
    return f"pbkdf2_sha256${PBKDF2_ROUNDS}${salt.hex()}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, rounds, salt, digest = stored.split("$")
    except ValueError:
        return False
    test = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds))
    return hmac.compare_digest(test.hex(), digest)


# ---------- tokens (JWT, HS256) ----------
def _secret() -> bytes:
    """FAIRMILE_SECRET if set, otherwise a random key created once and kept next to the database."""
    if os.environ.get("FAIRMILE_SECRET"):
        return os.environ["FAIRMILE_SECRET"].encode()
    key_file = DB_PATH.parent / "secret.key"
    if not key_file.exists():
        key_file.parent.mkdir(parents=True, exist_ok=True)
        key_file.write_text(secrets.token_hex(32))
    return key_file.read_text().strip().encode()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_token(user) -> str:
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    now = int(time.time())
    body = _b64(json.dumps({"sub": user["id"], "ver": user["token_version"], "role": user["role"],
                            "iat": now, "exp": now + TOKEN_DAYS * 86400}).encode())
    sig = _b64(hmac.new(_secret(), f"{header}.{body}".encode(), hashlib.sha256).digest())
    return f"{header}.{body}.{sig}"


def read_token(token: str) -> Optional[dict]:
    try:
        header, body, sig = token.split(".")
        good = _b64(hmac.new(_secret(), f"{header}.{body}".encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            return None
        claims = json.loads(_unb64(body))
        return claims if claims.get("exp", 0) > time.time() else None
    except (ValueError, json.JSONDecodeError):
        return None


# ---------- request dependencies ----------
def public_user(u) -> dict:
    return {"id": u["id"], "email": u["email"], "name": u["name"], "role": u["role"],
            "active": bool(u["active"]), "created_at": u["created_at"], "last_login": u["last_login"]}


def optional_user(authorization: Optional[str] = Header(default=None)):
    """The signed-in user, or None. A missing token is fine; a bad or expired one is a 401."""
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    claims = read_token(token) if scheme.lower() == "bearer" else None
    if not claims:
        raise HTTPException(401, "Your session has expired. Please sign in again.")
    with db() as con:
        user = con.execute("SELECT * FROM users WHERE id = ?", (claims["sub"],)).fetchone()
    if not user or not user["active"] or user["token_version"] != claims.get("ver"):
        raise HTTPException(401, "Your session has expired. Please sign in again.")
    return user


def current_user(user=Depends(optional_user)):
    if user is None:
        raise HTTPException(401, "Please sign in first.")
    return user


def admin_user(user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Only admins can do that.")
    return user


# ---------- sign-in throttling ----------
_fails: dict[str, list[float]] = {}


def _throttled(key: str) -> bool:
    now = time.time()
    _fails[key] = [t for t in _fails.get(key, []) if now - t < FAIL_WINDOW]
    return len(_fails[key]) >= MAX_FAILS


# ---------- request bodies ----------
def strong_password(v: str) -> str:
    if not (re.search(r"[A-Za-z]", v) and re.search(r"\d", v)):
        raise ValueError("Password needs at least one letter and one number")
    return v


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)

    @field_validator("email")
    @classmethod
    def normal_email(cls, v):
        v = v.strip().lower()
        if not EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address")
        return v


class Register(Credentials):
    name: str = Field(min_length=2, max_length=60)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("name")
    @classmethod
    def clean_name(cls, v):
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Name must be at least 2 characters")
        return v

    @field_validator("password")
    @classmethod
    def check_strength(cls, v):
        return strong_password(v)


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=8, max_length=200)

    @field_validator("new")
    @classmethod
    def check_strength(cls, v):
        return strong_password(v)


class AdminUserIn(BaseModel):
    role: Optional[Literal["user", "admin"]] = None
    active: Optional[bool] = None


# ---------- routes ----------
router = APIRouter(prefix="/api")


@router.post("/auth/register", status_code=201)
def register(body: Register):
    with db() as con:
        if con.execute("SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)", (body.email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists.")
        # The very first account on a fresh install becomes the admin, so someone can manage the site.
        first = con.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"] == 0
        now = time.time()
        uid = insert_id(
            con,
            "INSERT INTO users (email, name, password_hash, role, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)",
            (body.email, body.name, hash_password(body.password), "admin" if first else "user", now, now),
        )
        user = con.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    return {"token": make_token(user), "user": public_user(user)}


@router.post("/auth/login")
def login(body: Credentials, request: Request):
    key = f"{body.email}|{request.client.host if request.client else ''}"
    if _throttled(key):
        raise HTTPException(429, "Too many wrong passwords. Wait 10 minutes and try again.")
    with db() as con:
        user = con.execute("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (body.email,)).fetchone()
        if not user or not check_password(body.password, user["password_hash"]):
            _fails.setdefault(key, []).append(time.time())
            raise HTTPException(401, "Email or password is wrong.")
        if not user["active"]:
            raise HTTPException(403, "This account has been disabled.")
        con.execute("UPDATE users SET last_login = ? WHERE id = ?", (time.time(), user["id"]))
        user = con.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
    _fails.pop(key, None)
    return {"token": make_token(user), "user": public_user(user)}


@router.get("/auth/me")
def me(user=Depends(current_user)):
    return public_user(user)


@router.patch("/auth/me")
def update_me(body: ProfileIn, user=Depends(current_user)):
    with db() as con:
        con.execute("UPDATE users SET name = ? WHERE id = ?", (" ".join(body.name.split()), user["id"]))
        return public_user(con.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone())


@router.post("/auth/password")
def change_password(body: PasswordIn, user=Depends(current_user)):
    if not check_password(body.current, user["password_hash"]):
        raise HTTPException(400, "Your current password is wrong.")
    with db() as con:
        con.execute("UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
                    (hash_password(body.new), user["id"]))
        fresh = con.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
    return {"token": make_token(fresh), "user": public_user(fresh)}


@router.post("/auth/logout-all")
def logout_all(user=Depends(current_user)):
    with db() as con:
        con.execute("UPDATE users SET token_version = token_version + 1 WHERE id = ?", (user["id"],))
    return {"ok": True}


# Saved cars and valuations need the listings store, so main.py adds those routes.

# ---------- admin ----------
def _active_admins(con) -> int:
    return con.execute("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1").fetchone()["cnt"]


@router.get("/admin/users")
def admin_users(_=Depends(admin_user)):
    with db() as con:
        rows = con.execute("""
            SELECT u.*, (SELECT COUNT(*) FROM saved_cars s WHERE s.user_id = u.id) AS saved,
                        (SELECT COUNT(*) FROM valuations v WHERE v.user_id = u.id) AS valuations
            FROM users u ORDER BY u.created_at DESC""").fetchall()
    return [{**public_user(r), "saved": r["saved"], "valuations": r["valuations"]} for r in rows]


@router.patch("/admin/users/{user_id}")
def admin_update_user(user_id: int, body: AdminUserIn, admin=Depends(admin_user)):
    with db() as con:
        target = con.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "No such user.")
        losing_admin = target["role"] == "admin" and target["active"] and (body.role == "user" or body.active is False)
        if losing_admin and _active_admins(con) <= 1:
            raise HTTPException(400, "This is the last admin. Make someone else an admin first.")
        if body.role is not None:
            con.execute("UPDATE users SET role = ?, token_version = token_version + 1 WHERE id = ?", (body.role, user_id))
        if body.active is not None:
            con.execute("UPDATE users SET active = ?, token_version = token_version + 1 WHERE id = ?",
                        (int(body.active), user_id))
        return public_user(con.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


@router.delete("/admin/users/{user_id}")
def admin_delete_user(user_id: int, admin=Depends(admin_user)):
    if user_id == admin["id"]:
        raise HTTPException(400, "You can't delete your own account here.")
    with db() as con:
        target = con.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "No such user.")
        if target["role"] == "admin" and target["active"] and _active_admins(con) <= 1:
            raise HTTPException(400, "This is the last admin.")
        con.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return {"ok": True}


@router.get("/admin/overview")
def admin_overview(_=Depends(admin_user)):
    week = time.time() - 7 * 86400
    with db() as con:
        one = lambda sql, *a: con.execute(sql, a).fetchone()["cnt"]
        recent = con.execute("""
            SELECT v.id, v.car, v.price, v.created_at, u.name, u.email FROM valuations v
            JOIN users u ON u.id = v.user_id ORDER BY v.created_at DESC LIMIT 8""").fetchall()
        return {
            "users": one("SELECT COUNT(*) AS cnt FROM users"),
            "admins": one("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'"),
            "new_this_week": one("SELECT COUNT(*) AS cnt FROM users WHERE created_at > ?", week),
            "valuations": one("SELECT COUNT(*) AS cnt FROM valuations"),
            "valuations_this_week": one("SELECT COUNT(*) AS cnt FROM valuations WHERE created_at > ?", week),
            "saved": one("SELECT COUNT(*) AS cnt FROM saved_cars"),
            "recent": [{"id": r["id"], "car": json.loads(r["car"]), "price": r["price"], "created_at": r["created_at"],
                        "user": r["name"], "email": r["email"]} for r in recent],
        }
