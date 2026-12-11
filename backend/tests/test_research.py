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
