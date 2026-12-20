"""界面状态只由最终处置决定。"""

from ui_state import approval_groups, count_statuses, status_for


def test_decision_maps_to_final_status():
    assert status_for({"decision": "pass"}) == "exported"
    assert status_for({"decision": "hold"}) == "held"
    assert status_for({"decision": "block"}) == "blocked"


def test_status_counts_follow_results():
    items = [
        {"decision": "pass", "stage": "export"},
        {"decision": "hold", "stage": "season_window"},
        {"decision": "block", "stage": "price_floor"},
    ]
    assert count_statuses(items) == {"exported": 1, "held": 1, "blocked": 1}


def test_price_floor_block_never_enters_approval_queue():
    items = [
        {"decision": "hold", "stage": "material_missing", "id": "missing"},
        {"decision": "block", "stage": "price_floor", "id": "floor"},
    ]
    groups = approval_groups(items)
    assert [x["id"] for x in groups["information"]] == ["missing"]
    assert [x["id"] for x in groups["blocked"]] == ["floor"]
    assert all(x["id"] != "floor" for group in ("decision", "information", "other") for x in groups[group])
