"""会话内演示审批状态机测试：纯内存，不写库、不改 results.json、不调用模型。"""
import pytest

from demo_approval import (apply_demo_approvals, approval_records_rows,
                           batch_demo_decide, record_demo_decision,
                           reset_demo_approvals)
from ui_state import count_statuses


def _sample_items():
    items = []
    for i in range(18):
        items.append({"id": f"P{i:02d}", "decision": "pass", "stage": "export", "risk_level": "low"})
    for i in range(24):
        items.append({"id": f"B{i:02d}", "decision": "block", "stage": "vision", "risk_level": "high"})
    for i in range(8):
        items.append({"id": f"H{i:02d}", "decision": "hold", "stage": "season_window", "risk_level": "medium"})
    return items


def test_approve_reject_and_reset_counts_18_24_8():
    items = _sample_items()
    session_state = {"demo_approvals": {}}
    assert count_statuses(apply_demo_approvals(items, session_state["demo_approvals"])) == {
        "exported": 18, "blocked": 24, "held": 8
    }

    # 通过 1 款：18/24/8 -> 19/24/7（允许不填理由）
    session_state["demo_approvals"] = record_demo_decision(
        session_state["demo_approvals"], items, "H00", "通过", now="2026-12-21 12:00:00"
    )
    assert count_statuses(apply_demo_approvals(items, session_state["demo_approvals"])) == {
        "exported": 19, "blocked": 24, "held": 7
    }

    # 驳回 1 款：19/24/7 -> 19/25/6
    session_state["demo_approvals"] = record_demo_decision(
        session_state["demo_approvals"], items, "H01", "驳回", now="2026-12-21 12:01:00"
    )
    assert count_statuses(apply_demo_approvals(items, session_state["demo_approvals"])) == {
        "exported": 19, "blocked": 25, "held": 6
    }

    # 审批记录包含款号、决定、时间（倒序）
    records = approval_records_rows(session_state["demo_approvals"])
    assert len(records) == 2
    assert records[0]["款号"] == "H01" and records[0]["决定"] == "驳回" and records[0]["时间"] == "2026-12-21 12:01:00"
    assert records[1]["款号"] == "H00" and records[1]["决定"] == "通过" and records[1]["时间"] == "2026-12-21 12:00:00"

    # 重置后恢复 18/24/8 并清空记录
    reset_demo_approvals(session_state)
    assert session_state["demo_approvals"] == {}
    assert count_statuses(apply_demo_approvals(items, session_state["demo_approvals"])) == {
        "exported": 18, "blocked": 24, "held": 8
    }


def test_blocked_item_cannot_be_approved_or_overridden():
    items = _sample_items()
    with pytest.raises(ValueError, match="禁止会话审批改写"):
        record_demo_decision({}, items, "B00", "通过")

    # 即使伪造了审批记录，apply_demo_approvals 也不会放行高风险拦截款
    forged = {"B00": {"result": "通过", "approver": "x", "reason": "", "decided_at": "2026-12-21 12:00:00"}}
    projected = apply_demo_approvals(items, forged)
    b00 = next(x for x in projected if x["id"] == "B00")
    assert b00["decision"] == "block"


def test_batch_demo_decide_skips_blocked_and_decided_items():
    items = _sample_items()
    initial = record_demo_decision({}, items, "H00", "驳回", now="2026-12-21 12:00:00")
    updated, applied, skipped = batch_demo_decide(
        initial, items, [x["id"] for x in items], "通过", now="2026-12-21 12:02:00"
    )
    assert len(applied) == 7
    assert "H00" in skipped and "B00" in skipped and "P00" in skipped
    assert count_statuses(apply_demo_approvals(items, updated)) == {
        "exported": 25, "blocked": 25, "held": 0
    }
