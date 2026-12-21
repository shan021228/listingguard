"""上新入口离线单测：严格主题优先匹配、无匹配如实空返回、重搜循环与阶段推进。"""
from intake_service import (PIPELINE_STAGES, advance_intake_task,
                            check_upload_rules, create_sourcing_tasks,
                            create_upload_task, handle_intake_message,
                            intake_stage_badge, parse_intake_intent,
                            search_candidates)


def test_three_phrasings_same_requirement_extract_consistent_theme_and_budget():
    from intake_service import extract_requirement
    phrasings = (
        "想上一款适合新年的，30块以内",
        "过年拍照用的红色背景，不超过30元",
        "元旦想上个喜庆一点的，预算30元以内",
    )
    for text in phrasings:
        res = extract_requirement(text)
        assert res["theme"] == "新年", text
        assert res["price_max"] == 30.0, text
        assert res["extracted"]["主题"] == "新年"
        assert res["extracted"]["价格上限"] == "≤ ¥30"
        assert res["parser_mode"] == "演示解析"
    # 缺失字段不硬猜
    minimal = extract_requirement("想上一款适合新年的")
    assert minimal["extracted"]["主题"] == "新年"
    assert minimal["extracted"]["颜色"] is None
    assert minimal["extracted"]["价格上限"] is None


def test_new_year_query_returns_only_new_year_within_budget():
    state = {"messages": []}
    tasks = []
    state, tasks, reply = handle_intake_message(
        "适合新年的背景布，30元以内", state, existing_tasks=tasks, now="2026-12-21 14:25:00"
    )
    assert reply["candidates"]
    assert all(c["theme"] == "新年" for c in reply["candidates"])
    assert all(c["price_yuan"] <= 30 for c in reply["candidates"])
    assert all("新年" in c["match_reason"] for c in reply["candidates"])


def test_unmatched_theme_returns_empty_without_fallback_padding():
    state = {"messages": []}
    tasks = []
    state, tasks, reply = handle_intake_message(
        "适合恐龙主题的背景布，30元以内", state, existing_tasks=tasks, now="2026-12-21 14:25:10"
    )
    assert reply["candidates"] == []
    assert "没找到对应主题" in reply["text"]
    assert "不" in reply["text"] and "凑数" in reply["text"]


def test_chat_search_refine_switch_theme_and_confirm_loop():
    state = {"messages": []}
    tasks = []

    state, tasks, r1 = handle_intake_message(
        "我想上新圣诞节背景布，30元以内，适合拍照", state, existing_tasks=tasks, now="2026-12-21 14:15:00"
    )
    assert r1["candidates"]
    assert all(c["theme"] == "圣诞节" and c["price_yuan"] <= 30 for c in r1["candidates"])

    state, tasks, r2 = handle_intake_message(
        "太贵了，要更便宜的", state, existing_tasks=tasks, now="2026-12-21 14:15:10"
    )
    assert r2["candidates"]
    assert all(c["theme"] == "圣诞节" for c in r2["candidates"])
    assert max(c["price_yuan"] for c in r2["candidates"]) <= 28

    state, tasks, r3 = handle_intake_message(
        "换万圣节主题", state, existing_tasks=tasks, now="2026-12-21 14:15:20"
    )
    assert r3["candidates"]
    assert all(c["theme"] == "万圣节" for c in r3["candidates"])

    state, tasks, r4 = handle_intake_message(
        "是这个", state, existing_tasks=tasks, now="2026-12-21 14:15:30"
    )
    assert len(tasks) == 1
    assert tasks[0]["id"] == "NEW-001"
    assert tasks[0]["theme"] == "万圣节"
    assert r4["created_ids"] == ["NEW-001"]

    for expected_stage in PIPELINE_STAGES[1:]:
        tasks, changed = advance_intake_task(tasks, "NEW-001")
        assert changed
        assert tasks[0]["current_stage"] == expected_stage
        assert any(mark in intake_stage_badge(expected_stage) for mark in ("🟡", "🟣", "🟢", "🔴"))


def test_parse_intent_reject_excludes_previous_candidates():
    prev = {
        "theme": "圣诞节",
        "price_max": 35,
        "last_candidates": [{"id": "CAND-XM1", "price_yuan": 32}],
        "exclude_ids": [],
    }
    intent = parse_intake_intent("不是，换一批", prev)
    assert intent["action"] == "search"
    assert intent["theme"] == "圣诞节"
    assert "CAND-XM1" in intent["exclude_ids"]


def test_search_candidates_and_upload_rule_gate_preserved():
    all_rows = search_candidates(theme="全部", season_window="14-45 天（当季）", price_min=20, price_max=40)
    assert len(all_rows) >= 10
    decision, risk, note = check_upload_rules("测试背景布", "", "150x210")
    assert decision == "hold" and risk == "medium"
    tasks, created = create_sourcing_tasks(all_rows[:1], now="2026-12-21 14:16:00")
    assert created == ["NEW-001"]
    tasks, uid = create_upload_task(title="雪景", material="涤纶", size="150x210cm", existing_tasks=tasks)
    assert uid == "NEW-002"
