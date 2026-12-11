import os
import tempfile
import time

os.environ["KAKASHA_DB"] = os.path.join(tempfile.mkdtemp(), "accounts.db")

from fastapi.testclient import TestClient

from app import store
from app.main import RateLimiter, app

client = TestClient(app)


def test_signup_login_me_flow():
    email = "student@example.com"
    r = client.post("/api/auth/signup", json={"email": email, "password": "correct-horse-1"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user_id"].startswith("u")
    token = body["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == email
    dup = client.post("/api/auth/signup", json={"email": email, "password": "correct-horse-1"})
    assert dup.status_code == 400
    bad = client.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
    assert bad.status_code == 401
    good = client.post("/api/auth/login", json={"email": email, "password": "correct-horse-1"})
    assert good.status_code == 200
    anon = client.get("/api/auth/me")
    assert anon.status_code == 401


def test_token_uid_overrides_client_user_id():
    r = client.post("/api/auth/signup", json={"email": "owner@example.com", "password": "correct-horse-2"})
    token = r.json()["token"]
    uid = r.json()["user_id"]
    solved = client.post(
        "/api/solve",
        json={"expression": "x**2", "operation": "differentiate", "variable": "x", "user_id": "anonymous"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert solved.status_code == 200
    mine = client.get(f"/api/mastery/{uid}").json()
    assert len(mine["recent_solves"]) >= 1
    anon = client.get("/api/mastery/anonymous").json()
    assert all(s["input_text"] != "x**2" for s in anon["recent_solves"])


def test_share_roundtrip():
    payload = {"expression": "x*exp(x)", "operation": "integrate", "variable": "x"}
    made = client.post("/api/share", json={"payload": payload})
    assert made.status_code == 200
    code = made.json()["code"]
    got = client.get(f"/api/share/{code}")
    assert got.status_code == 200
    assert got.json()["payload"] == payload
    assert client.get("/api/share/doesnotexist").status_code == 404
    big = client.post("/api/share", json={"payload": {"x": "y" * 15000}})
    assert big.status_code == 422


def test_review_queue_due_after_interval():
    uid = "review-user-1"
    for _ in range(3):
        store.record_attempt(uid, "calculus-1", True)
    # Backdate attempts by 10 days: score 100% gives a 7 day interval, so due.
    with store._connect() as conn:
        conn.execute(
            store._q("UPDATE attempts SET created_at = ? WHERE user_id = ?"),
            (time.time() - 10 * 86400, uid),
        )
    body = client.get(f"/api/review-queue/{uid}").json()
    topics = [d["topic"] for d in body["due"]]
    assert "calculus-1" in topics
    entry = [d for d in body["due"] if d["topic"] == "calculus-1"][0]
    assert entry["interval_days"] == 7
    assert "question" in entry
    # Fresh attempts are not due.
    store.record_attempt("review-user-2", "calculus-1", True)
    fresh = client.get("/api/review-queue/review-user-2").json()
    assert fresh["due"] == []


def test_rate_limiter_unit():
    limiter = RateLimiter(limit_per_minute=2, window_seconds=60)
    assert limiter.allow("k", now=1000.0) is True
    assert limiter.allow("k", now=1001.0) is True
    assert limiter.allow("k", now=1002.0) is False
    assert limiter.allow("other", now=1002.0) is True
    assert limiter.allow("k", now=1061.0) is True


def test_error_report_stored():
    r = client.post("/api/errors", json={"message": "boom in widget", "url": "https://example.test/x"})
    assert r.status_code == 200
    assert r.json()["stored"] is True
    assert client.post("/api/errors", json={"message": "  "}).status_code == 422
