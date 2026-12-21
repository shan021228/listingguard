"""上新入口离线单测：对话找品意图解析、重搜循环、确认建任务与阶段推进。"""
from intake_service import (PIPELINE_STAGES, advance_intake_task,
                            check_upload_rules, create_sourcing_tasks,
                            create_upload_task, handle_intake_message,
                            intake_stage_badge, parse_intake_intent,
                            search_candidates)


def test_chat_search_refine_switch_theme_and_confirm_loop():
    state = {"messages": []}
    tasks = []

    # 1. 输入自然语言需求
    state, tasks, r1 = handle_intake_message(
        "我想上新圣诞节背景布，30元以内，适合拍照", state, existing_tasks=tasks, now="2026-12-21 14:15:00"
    )
    assert r1["candidates"]
    assert all(c["theme"] == "圣诞节" and c["price_yuan"] <= 30 for c in r1["candidates"])
    assert all(c["data_status"] == "演示候选数据" for c in r1["candidates"])
    assert all(c["match_reason"] and c["source"] for c in r1["candidates"])

    # 2. 否定并要求更便宜
    state, tasks, r2 = handle_intake_message(
        "太贵了，要更便宜的", state, existing_tasks=tasks, now="2026-12-21 14:15:10"
    )
    assert r2["candidates"]
    assert max(c["price_yuan"] for c in r2["candidates"]) <= 28

    # 3. 换万圣节主题重搜
    state, tasks, r3 = handle_intake_message(
        "换万圣节主题", state, existing_tasks=tasks, now="2026-12-21 14:15:20"
    )
    assert r3["candidates"]
    assert all(c["theme"] == "万圣节" for c in r3["candidates"])

    # 4. 确认「是这个」生成任务
    state, tasks, r4 = handle_intake_message(
        "是这个", state, existing_tasks=tasks, now="2026-12-21 14:15:30"
    )
    assert len(tasks) == 1
    assert tasks[0]["id"] == "NEW-001"
    assert tasks[0]["current_stage"] == "合规预检"
    assert tasks[0]["human_node"] == "选品确认"
    assert r4["created_ids"] == ["NEW-001"]

    # 5. 推进全部阶段
    for expected_stage in PIPELINE_STAGES[1:]:
        tasks, changed = advance_intake_task(tasks, "NEW-001")
        assert changed
        assert tasks[0]["current_stage"] == expected_stage
        assert any(mark in intake_stage_badge(expected_stage) for mark in ("🟡", "🟣", "🟢", "🔴"))


def test_parse_intent_reject_excludes_previous_candidates():
    prev = {
        "theme": "圣诞节",
        "price_max": 35,
        "last_candidates": [{"id": "CAND-02", "price_yuan": 32}],
        "exclude_ids": [],
    }
    intent = parse_intake_intent("不是，换一批", prev)
    assert intent["action"] == "search"
    assert "CAND-02" in intent["exclude_ids"]


def test_search_candidates_and_upload_rule_gate_preserved():
    all_rows = search_candidates(theme="全部", season_window="14-45 天（当季）", price_min=20, price_max=40)
    assert len(all_rows) >= 6
    decision, risk, note = check_upload_rules("测试背景布", "", "150x210")
    assert decision == "hold" and risk == "medium"
    assert "材质缺失" in note and "尺寸缺少单位" in note
    tasks, created = create_sourcing_tasks(all_rows[:1], now="2026-12-21 14:16:00")
    assert created == ["NEW-001"]
    tasks, uid = create_upload_task(title="雪景", material="涤纶", size="150x210cm", existing_tasks=tasks)
    assert uid == "NEW-002"
