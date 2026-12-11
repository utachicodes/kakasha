"""SQLite persistence for solve history and learner mastery."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time

_lock = threading.Lock()


def db_path() -> str:
    return os.environ.get("KAKASHA_DB", "kakasha.db")


def _connect():
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with _lock, _connect() as conn:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS solves (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT, operation TEXT, classification TEXT,
                input_text TEXT, result_text TEXT, verification_status TEXT,
                created_at REAL)"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT, topic TEXT, correct INTEGER, created_at REAL)"""
        )
        conn.commit()


def record_solve(user_id, operation, classification, input_text, result_text, status):
    init_db()
    with _lock, _connect() as conn:
        conn.execute(
            "INSERT INTO solves (user_id, operation, classification, input_text, result_text, verification_status, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user_id, operation, classification, input_text, result_text, status, time.time()),
        )
        conn.commit()


def record_attempt(user_id, topic, correct: bool):
    init_db()
    with _lock, _connect() as conn:
        conn.execute(
            "INSERT INTO attempts (user_id, topic, correct, created_at) VALUES (?, ?, ?, ?)",
            (user_id, topic, 1 if correct else 0, time.time()),
        )
        conn.commit()


def mastery(user_id: str):
    init_db()
    with _lock, _connect() as conn:
        rows = conn.execute(
            "SELECT topic, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? GROUP BY topic",
            (user_id,),
        ).fetchall()
        history = conn.execute(
            "SELECT operation, classification, input_text, result_text, verification_status, created_at"
            " FROM solves WHERE user_id = ? ORDER BY id DESC LIMIT 50",
            (user_id,),
        ).fetchall()
    topics = {}
    for r in rows:
        n = r["n"]
        c = r["c"] or 0
        topics[r["topic"]] = {"attempts": n, "correct": c, "score": (c / n if n else 0.0)}
    return {
        "user_id": user_id,
        "topics": topics,
        "recent_solves": [dict(h) for h in history],
    }
