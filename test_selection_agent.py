import json

import pytest

from selection_agent import rank_candidates


def _fixtures(tmp_path):
    pool = tmp_path / "pool.csv"
    pool.write_text("主题,成本,店铺,款式\n万圣节,20,店A,南瓜\n日常,20,店B,气球\n", encoding="utf-8")
    trend = tmp_path / "trend.json"
    trend.write_text(json.dumps({"placeholder": True, "heat": {"万圣节": 0.8, "日常": 0.6}}), encoding="utf-8")
    bands = tmp_path / "bands.json"
    bands.write_text(json.dumps({"placeholder": True, "bands": {"万圣节": [20, 40], "日常": [20, 40]}}), encoding="utf-8")
    return pool, trend, bands


def test_selection_score_order(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    rows = rank_candidates(pool, "2026-09-20", trend, bands)
    assert rows[0]["主题"] == "万圣节"
    assert all(row["data_status"].startswith("占位数据") for row in rows)


def test_outside_season_window_is_downweighted(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    near = rank_candidates(pool, "2026-09-20", trend, bands)
    far = rank_candidates(pool, "2026-01-01", trend, bands)
    near_halloween = next(row for row in near if row["主题"] == "万圣节")
    far_halloween = next(row for row in far if row["主题"] == "万圣节")
    assert far_halloween["season_score"] < near_halloween["season_score"]
    assert far_halloween["score"] < near_halloween["score"]


def test_missing_placeholder_data_raises(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    trend.unlink()
    with pytest.raises(FileNotFoundError):
        rank_candidates(pool, "2026-09-20", trend, bands)


def test_unconfigured_theme_raises(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    trend.write_text(json.dumps({"placeholder": True, "heat": {"日常": 0.6}}), encoding="utf-8")
    with pytest.raises(ValueError, match="占位趋势或价带缺失"):
        rank_candidates(pool, "2026-09-20", trend, bands)


def test_scores_are_normalized_and_duplicate_product_uses_one_slot(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    with pool.open("a", encoding="utf-8") as handle:
        handle.write("万圣节,20,店C,南瓜\n")
    rows = rank_candidates(pool, "2026-09-20", trend, bands)
    assert len(rows) == 2
    assert all(0 <= row[field] <= 100 for row in rows
               for field in ("trend_score", "season_score", "price_score", "score"))


def test_close_to_holiday_scores_higher_before_cutoff(tmp_path):
    pool, trend, bands = _fixtures(tmp_path)
    earlier = rank_candidates(pool, "2026-09-20", trend, bands)
    nearer = rank_candidates(pool, "2026-10-10", trend, bands)
    first = next(row for row in earlier if row["主题"] == "万圣节")
    second = next(row for row in nearer if row["主题"] == "万圣节")
    assert second["season_score"] > first["season_score"]


def test_selection_call_writes_real_monitor_row(tmp_path):
    from gates import init_db
    pool, trend, bands = _fixtures(tmp_path)
    db = init_db(tmp_path / "selection.db")
    rank_candidates(pool, "2026-09-20", trend, bands, db=db)
    row = db.execute("SELECT node,decision,model_name FROM agent_runs").fetchone()
    assert row == ("selection", "pass", "code")
    db.close()
