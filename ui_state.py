"""界面唯一的处置到状态映射。"""

DECISION_STATUS = {
    "pass": "exported",
    "hold": "held",
    "block": "blocked",
}
STATUS_LABEL = {
    "exported": "已导出",
    "held": "待人工处理",
    "blocked": "已拦截·仅查看",
}
DECISION_STAGES = {"season_window", "pricing_above_band"}
INFO_STAGES = {"size_unit", "size_missing", "material_missing"}

def status_for(item):
    return DECISION_STATUS[item["decision"]]

def status_label(item):
    return STATUS_LABEL[status_for(item)]

def count_statuses(items):
    counts = {status: 0 for status in DECISION_STATUS.values()}
    for item in items:
        counts[status_for(item)] += 1
    return counts

def approval_groups(items):
    held = [item for item in items if status_for(item) == "held"]
    return {
        "decision": [item for item in held if item["stage"] in DECISION_STAGES],
        "information": [item for item in held if item["stage"] in INFO_STAGES],
        "other": [item for item in held if item["stage"] not in DECISION_STAGES | INFO_STAGES],
        "blocked": [item for item in items if status_for(item) == "blocked"],
    }

