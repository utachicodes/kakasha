from app.research import abc_search, diophantine_search


def test_abc_search_returns_only_quality_above_one():
    out = abc_search(80)
    assert out["status_label"]
    for row in out["top"]:
        assert row["quality"] > 1.0
        assert row["a"] + row["b"] == row["c"]


def test_diophantine_exponent3_none_in_small_bound():
    out = diophantine_search(3, 30)
    assert out["count"] == 0
    assert "not a proof" in out["status_label"]


def test_radical_table_matches_trial_division():
    from app.research import _radical_table

    def rad(n):
        out, d = 1, 2
        while d * d <= n:
            if n % d == 0:
                out *= d
                while n % d == 0:
                    n //= d
            d += 1
        return out * (n if n > 1 else 1)

    table = _radical_table(500)
    assert all(table[k] == rad(k) for k in range(1, 501))


def test_abc_known_best_triple():
    # 2 + 3^10*109 = 23^5 is the classic; within small bounds 1 + 8 = 9 is top-tier.
    out = abc_search(100)
    assert any((r["a"], r["b"], r["c"]) in {(1, 8, 9), (8, 1, 9)} for r in out["top"])


def test_abc_bound_is_clamped_and_fast(monkeypatch):
    import time

    monkeypatch.delenv("KAKASHA_ABC_MAX_BOUND", raising=False)
    t = time.process_time()
    out = abc_search(10**9)
    assert time.process_time() - t < 5.0
    assert out["bound"] == 1000


def test_abc_cap_env_override_is_itself_capped(monkeypatch):
    from app.research import abc_max_bound

    monkeypatch.setenv("KAKASHA_ABC_MAX_BOUND", "300")
    assert abc_max_bound() == 300
    monkeypatch.setenv("KAKASHA_ABC_MAX_BOUND", "10000000")
    assert abc_max_bound() == 5000
    monkeypatch.setenv("KAKASHA_ABC_MAX_BOUND", "junk")
    assert abc_max_bound() == 1000
