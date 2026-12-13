import os
import tempfile
import time

os.environ["KAKASHA_DB"] = os.path.join(tempfile.mkdtemp(), "accounts.db")

from fastapi.testclient import TestClient

from app import store
from app.main import RateLimiter, app

client = TestClient(app)


def test_no_account_endpoints():
    # Accounts were removed by product decision: identity is a
    # browser-generated id, so auth routes must not exist.
    assert client.post("/api/auth/login", json={"email": "a@b.co", "password": "whatever123"}).status_code == 404
    assert client.get("/api/auth/me").status_code == 404


def test_browser_uid_groups_history():
    uid = "browser-test-uid-1"
    solved = client.post(
        "/api/solve",
        json={"expression": "x**7", "operation": "differentiate", "variable": "x", "user_id": uid},
    )
    assert solved.status_code == 200
    mine = client.get(f"/api/mastery/{uid}").json()
    assert any(s["input_text"] == "x**7" for s in mine["recent_solves"])
    other = client.get("/api/mastery/browser-test-uid-other").json()
    assert all(s["input_text"] != "x**7" for s in other["recent_solves"])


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
    entry = next(d for d in body["due"] if d["topic"] == "calculus-1")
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
