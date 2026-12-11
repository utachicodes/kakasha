"""Persistence for solve history and learner mastery.

Uses PostgreSQL when DATABASE_URL points at a Postgres database (the
docker-compose deployment does this), and SQLite otherwise. The query
shapes are identical apart from placeholders.
"""
from __future__ import annotations

import os
import sqlite3
import threading
import time
from contextlib import contextmanager

_lock = threading.Lock()


def _database_url() -> str:
    return os.environ.get("DATABASE_URL", "")


def _is_postgres() -> bool:
    return _database_url().startswith(("postgres://", "postgresql://"))


def db_path() -> str:
    explicit = os.environ.get("KAKASHA_DB", "")
    if explicit:
        return explicit
    # Serverless filesystems are read-only except /tmp (Vercel sets VERCEL=1).
    if os.environ.get("VERCEL"):
        return "/tmp/kakasha.db"
    return "kakasha.db"


@contextmanager
def _connect():
    if _is_postgres():
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(_database_url(), row_factory=dict_row)
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()
    else:
        conn = sqlite3.connect(db_path())
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()


def _q(sql: str) -> str:
    return sql.replace("?", "%s") if _is_postgres() else sql


def _rows(cursor) -> list:
    if _is_postgres():
        return cursor.fetchall()
    return [dict(r) for r in cursor.fetchall()]


def init_db():
    with _lock, _connect() as conn:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS solves (
                id BIGSERIAL PRIMARY KEY,
                user_id TEXT, operation TEXT, classification TEXT,
                input_text TEXT, result_text TEXT, verification_status TEXT,
                created_at DOUBLE PRECISION)"""
            if _is_postgres() else
            """CREATE TABLE IF NOT EXISTS solves (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT, operation TEXT, classification TEXT,
                input_text TEXT, result_text TEXT, verification_status TEXT,
                created_at REAL)"""
        )
        key_type = "BIGSERIAL PRIMARY KEY" if _is_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"
        conn.execute(
            f"""CREATE TABLE IF NOT EXISTS attempts (
                id {key_type},
                user_id TEXT, topic TEXT, correct INTEGER, created_at {('DOUBLE PRECISION' if _is_postgres() else 'REAL')})"""
        )
        ts_type = "DOUBLE PRECISION" if _is_postgres() else "REAL"
        conn.execute(
            f"""CREATE TABLE IF NOT EXISTS users (
                id {key_type},
                email TEXT UNIQUE, password_hash TEXT, created_at {ts_type})"""
        )
        conn.execute(
            f"""CREATE TABLE IF NOT EXISTS shares (
                code TEXT PRIMARY KEY, payload_json TEXT, created_at {ts_type})"""
        )
        conn.execute(
            f"""CREATE TABLE IF NOT EXISTS errors (
                id {key_type},
                message TEXT, url TEXT, user_id TEXT, created_at {ts_type})"""
        )


def record_solve(user_id, operation, classification, input_text, result_text, status):
    init_db()
    with _lock, _connect() as conn:
        conn.execute(
            _q("INSERT INTO solves (user_id, operation, classification, input_text, result_text, verification_status, created_at)"
               " VALUES (?, ?, ?, ?, ?, ?, ?)"),
            (user_id, operation, classification, input_text, result_text, status, time.time()),
        )


def record_attempt(user_id, topic, correct: bool):
    init_db()
    with _lock, _connect() as conn:
        conn.execute(
            _q("INSERT INTO attempts (user_id, topic, correct, created_at) VALUES (?, ?, ?, ?)"),
            (user_id, topic, 1 if correct else 0, time.time()),
        )


def mastery(user_id: str):
    init_db()
    with _lock, _connect() as conn:
        rows = _rows(conn.execute(
            _q("SELECT topic, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? GROUP BY topic"),
            (user_id,),
        ))
        history = _rows(conn.execute(
            _q("SELECT operation, classification, input_text, result_text, verification_status, created_at"
               " FROM solves WHERE user_id = ? ORDER BY id DESC LIMIT 50"),
            (user_id,),
        ))
    topics = {}
    for r in rows:
        n = r["n"]
        c = r["c"] or 0
        topics[r["topic"]] = {"attempts": int(n), "correct": int(c), "score": (c / n if n else 0.0)}
    return {
        "user_id": user_id,
        "topics": topics,
        "recent_solves": history,
        "backend": "postgresql" if _is_postgres() else "sqlite",
    }


def create_user(email: str, password_hash: str) -> int:
    init_db()
    with _lock, _connect() as conn:
        if _is_postgres():
            row = conn.execute(
                _q("INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?) RETURNING id"),
                (email, password_hash, time.time()),
            ).fetchone()
            return int(row["id"])
        cur = conn.execute(
            _q("INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)"),
            (email, password_hash, time.time()),
        )
        return int(cur.lastrowid)


def get_user_by_email(email: str):
    init_db()
    with _lock, _connect() as conn:
        rows = _rows(conn.execute(_q("SELECT id, email, password_hash FROM users WHERE email = ?"), (email,)))
    return rows[0] if rows else None


def get_user_by_id(user_id: int):
    init_db()
    with _lock, _connect() as conn:
        rows = _rows(conn.execute(_q("SELECT id, email FROM users WHERE id = ?"), (user_id,)))
    return rows[0] if rows else None


def create_share(code: str, payload_json: str) -> bool:
    init_db()
    try:
        with _lock, _connect() as conn:
            conn.execute(
                _q("INSERT INTO shares (code, payload_json, created_at) VALUES (?, ?, ?)"),
                (code, payload_json, time.time()),
            )
        return True
    except Exception:
        return False


def get_share(code: str):
    init_db()
    with _lock, _connect() as conn:
        rows = _rows(conn.execute(_q("SELECT payload_json, created_at FROM shares WHERE code = ?"), (code,)))
    return rows[0] if rows else None


def record_error(message: str, url: str, user_id: str) -> int:
    init_db()
    with _lock, _connect() as conn:
        if _is_postgres():
            row = conn.execute(
                _q("INSERT INTO errors (message, url, user_id, created_at) VALUES (?, ?, ?, ?) RETURNING id"),
                (message[:1000], url[:500], user_id, time.time()),
            ).fetchone()
            return int(row["id"])
        cur = conn.execute(
            _q("INSERT INTO errors (message, url, user_id, created_at) VALUES (?, ?, ?, ?)"),
            (message[:1000], url[:500], user_id, time.time()),
        )
        return int(cur.lastrowid)


def topic_attempt_stats(user_id: str):
    init_db()
    with _lock, _connect() as conn:
        rows = _rows(conn.execute(
            _q("SELECT topic, COUNT(*) AS n, SUM(correct) AS c, MAX(created_at) AS last_at"
               " FROM attempts WHERE user_id = ? GROUP BY topic"),
            (user_id,),
        ))
    return rows
