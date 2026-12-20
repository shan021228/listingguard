"""展示层数据变换回归测试；不启动页面或调用模型。"""
import base64

from dashboard_visuals import (badge_style, badge_text, bar_options,
                               donut_options, group_accuracy, theme_counts,
                               thumbnail_url)


def test_donut_and_theme_use_input_counts():
    items = [{"id": "P1", "decision": "pass"},
             {"id": "P2", "decision": "block"},
             {"id": "P3", "decision": "block"},
             {"id": "P4", "decision": "hold"}]
    products = {"P1": {"theme": "日常"}, "P2": {"theme": "节日"},
                "P3": {"theme": "节日"}, "P4": {"theme": "日常"}}
    chart = donut_options(items)
    assert {row["name"]: row["value"] for row in chart["series"][0]["data"]} == {
        "已导出": 1, "已拦截": 2, "待处理": 1}
    assert theme_counts(items, products) == {"日常": 2, "节日": 2}


def test_group_accuracy_uses_each_group_denominator():
    items = [{"group": "A", "decision": "pass", "expected": "pass"},
             {"group": "A", "decision": "hold", "expected": "block"},
             {"group": "B", "decision": "block", "expected": "block"}]
    assert group_accuracy(items) == [
        {"group": "A", "correct": 1, "total": 2, "rate": 50.0},
        {"group": "B", "correct": 1, "total": 1, "rate": 100.0},
        {"group": "C", "correct": 0, "total": 0, "rate": 0}]


def test_badges_and_reason_bars_keep_decisions_distinct():
    assert badge_text("pass") == "● 已导出"
    assert badge_text("block") == "● 已拦截"
    assert badge_text("hold") == "● 待处理"
    assert badge_text("high") == "● 高风险"
    assert "color:" in badge_style("● 已拦截", dark=True)
    assert "color:" in badge_style("● 已拦截", dark=False)
    chart = bar_options(["拦截", "挂起"], [2, 1], horizontal=True,
                        color=["#FF6B73", "#F4C95D"])
    assert [row["value"] for row in chart["series"][0]["data"]] == [2, 1]
    assert chart["series"][0]["data"][0]["itemStyle"]["color"] != chart["series"][0]["data"][1]["itemStyle"]["color"]


def test_thumbnail_uses_status_border_and_handles_missing_image(tmp_path):
    image = tmp_path / "sample.jpg"
    image.write_bytes(b"thumbnail")
    uri = thumbnail_url(image, "block")
    svg = base64.b64decode(uri.split(",", 1)[1]).decode("utf-8")
    assert 'stroke="#FF6B73"' in svg
    assert thumbnail_url(tmp_path / "missing.jpg", "hold") is None
