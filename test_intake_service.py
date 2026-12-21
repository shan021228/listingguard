"""上新入口离线单测：需求找品评分、上传规则闸门、任务创建与阶段推进。"""
from intake_service import (PIPELINE_STAGES, advance_intake_task,
                            check_upload_rules, create_sourcing_tasks,
                            create_upload_task, intake_stage_badge,
                            search_candidates)


def test_search_candidates_scores_and_filters_placeholder_pool():
    all_rows = search_candidates(theme="全部", season_window="14-45 天（当季）", price_min=20, price_max=40)
    assert len(all_rows) == 6
    assert all(row["data_status"] == "占位候选池" for row in all_rows)
    assert all_rows[0]["score"] >= all_rows[-1]["score"]

    # 校验 40% / 35% / 25% 加权口径
    sample = all_rows[0]
    expected = round(sample["trend_score"] * 0.40 + sample["season_score"] * 0.35 + sample["price_score"] * 0.25, 1)
    assert abs(sample["score"] - expected) <= 0.1

    halloween = search_candidates(theme="万圣节", season_window="14-45 天（当季）", price_min=20, price_max=35)
    assert len(halloween) == 1 and halloween[0]["theme"] == "万圣节"


def test_sourcing_and_upload_create_tasks_and_advance_stages():
    picked = search_candidates(theme="万圣节")
    tasks, created = create_sourcing_tasks(picked, now="2026-12-21 14:10:00")
    assert created == ["NEW-001"]
    assert tasks[0]["source"] == "需求找品"
    assert tasks[0]["current_stage"] == "合规预检"
    assert tasks[0]["human_node"] == "选品确认"

    tasks, upload_id = create_upload_task(
        title="冬季雪景背景布",
        material="涤纶",
        size="150x210cm",
        filename="snow.png",
        readonly=True,
        existing_tasks=tasks,
        now="2026-12-21 14:11:00",
    )
    assert upload_id == "NEW-002"
    assert tasks[1]["source"] == "上传设计"
    assert tasks[1]["rule_decision"] == "pass"
    assert "规则闸门演示" in tasks[1]["note"]

    # 推进完整阶段：合规预检 -> 类目属性 -> 定价 -> 人工审批 -> 已导出
    for expected_stage in PIPELINE_STAGES[1:]:
        tasks, changed = advance_intake_task(tasks, "NEW-001")
        assert changed
        assert tasks[0]["current_stage"] == expected_stage
        assert any(mark in intake_stage_badge(expected_stage) for mark in ("🟡", "🟣", "🟢", "🔴"))

    # 终点不再推进
    tasks, changed = advance_intake_task(tasks, "NEW-001")
    assert not changed


def test_upload_rule_gate_flags_missing_fields_without_model():
    decision, risk, note = check_upload_rules("测试背景布", "", "150x210")
    assert decision == "hold"
    assert risk == "medium"
    assert "材质缺失" in note and "尺寸缺少单位" in note
