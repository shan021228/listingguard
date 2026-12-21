"""云端只读演示的会话内审批逻辑：只改内存副本，绝不写数据库或 results.json。"""
from datetime import datetime


VALID_DEMO_DECISIONS = ("通过", "驳回")


def _timestamp(now=None):
    if now is None:
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(now, datetime):
        return now.strftime("%Y-%m-%d %H:%M:%S")
    return str(now)


def apply_demo_approvals(items, decisions):
    """基于原始评测结果和 session_state 决定，生成展示用副本。

    合规红线：原始 decision == "block" 的高风险拦截款绝不可被会话审批放行或改写。
    """
    decisions = decisions or {}
    projected = []
    for item in items:
        copy = dict(item)
        record = decisions.get(item["id"])
        if record and item["decision"] == "hold":
            result = record.get("result")
            if result == "通过":
                copy["original_decision"] = item["decision"]
                copy["original_stage"] = item.get("stage", "")
                copy["decision"] = "pass"
                copy["stage"] = "export"
                copy["demo_approval"] = dict(record)
            elif result == "驳回":
                copy["original_decision"] = item["decision"]
                copy["original_stage"] = item.get("stage", "")
                copy["decision"] = "block"
                copy["demo_approval"] = dict(record)
        projected.append(copy)
    return projected


def record_demo_decision(decisions, items, product_id, result, *,
                         approver="演示审批人", reason="", now=None):
    """在会话字典中记录单款待处理商品的通过/驳回决定。"""
    if result not in VALID_DEMO_DECISIONS:
        raise ValueError("审批决定无效，仅支持通过或驳回")
    target = next((item for item in items if item["id"] == product_id), None)
    if target is None:
        raise ValueError(f"未找到商品 {product_id}")
    if target["decision"] != "hold":
        raise ValueError(f"{product_id} 不是待人工商品，禁止会话审批改写")
    updated = dict(decisions or {})
    updated[product_id] = {
        "result": result,
        "approver": (approver or "演示审批人").strip() or "演示审批人",
        "reason": (reason or "").strip(),
        "decided_at": _timestamp(now),
    }
    return updated


def batch_demo_decide(decisions, items, product_ids, result, *,
                      approver="演示审批人", reason="批量审批", now=None):
    """批量审批：自动跳过高风险拦截款、已导出款以及已审批款。"""
    if result not in VALID_DEMO_DECISIONS:
        raise ValueError("审批决定无效，仅支持通过或驳回")
    updated = dict(decisions or {})
    item_map = {item["id"]: item for item in items}
    applied = []
    skipped = []
    ts = _timestamp(now)
    for product_id in product_ids:
        item = item_map.get(product_id)
        if item is None or item["decision"] != "hold" or product_id in updated:
            skipped.append(product_id)
            continue
        updated[product_id] = {
            "result": result,
            "approver": (approver or "演示审批人").strip() or "演示审批人",
            "reason": (reason or "").strip(),
            "decided_at": ts,
        }
        applied.append(product_id)
    return updated, applied, skipped


def reset_demo_approvals(session_state):
    """一键清空会话内审批记录，恢复初始评测计数。"""
    session_state["demo_approvals"] = {}


def approval_records_rows(decisions):
    """将 session_state 审批字典格式化为审批记录展示表。"""
    decisions = decisions or {}
    ordered = sorted(
        decisions.items(),
        key=lambda pair: (pair[1].get("decided_at", ""), pair[0]),
        reverse=True,
    )
    return [
        {
            "款号": product_id,
            "决定": rec.get("result", ""),
            "审批人": rec.get("approver", "演示审批人"),
            "理由": rec.get("reason") or "—",
            "时间": rec.get("decided_at", ""),
        }
        for product_id, rec in ordered
    ]
