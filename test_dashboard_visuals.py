"""展示层动态口径测试；不启动页面、不调用模型。"""
from dashboard_visuals import (badge_style, badge_text, compliance_chart,
                               decision_counts, donut_chart, group_accuracy,
                               theme_counts, thumbnail_url)


def test_donut_and_theme_use_input_counts():
    items = [{"id": "P1", "decision": "pass"},
             {"id": "P2", "decision": "block"},
             {"id": "P3", "decision": "block"},
             {"id": "P4", "decision": "hold"}]
    products = {"P1": {"theme": "日常"}, "P2": {"theme": "节日"},
                "P3": {"theme": "节日"}, "P4": {"theme": "日常"}}
    assert decision_counts(items) == {"pass": 1, "block": 2, "hold": 1}
    chart = donut_chart(items).to_dict()
    assert chart["mark"]["innerRadius"] > 0
    assert theme_counts(items, products) == {"日常": 2, "节日": 2}


def test_group_accuracy_uses_each_group_denominator():
    items = [{"group": "A", "decision": "pass", "expected": "pass"},
             {"group": "A", "decision": "hold", "expected": "block"},
             {"group": "B", "decision": "block", "expected": "block"}]
    assert group_accuracy(items) == [
        {"group": "A", "correct": 1, "total": 2, "rate": 50.0},
        {"group": "B", "correct": 1, "total": 1, "rate": 100.0},
        {"group": "C", "correct": 0, "total": 0, "rate": 0}]


def test_badges_and_reason_chart_keep_decisions_distinct():
    assert badge_text("pass") == "🟢 已导出"
    assert badge_text("block") == "🔴 已拦截"
    assert badge_text("hold") == "🟡 待处理"
    assert badge_text("high") == "🔴 高风险"
    assert "color:" in badge_style("🔴 已拦截", dark=True)
    assert "color:" in badge_style("🔴 已拦截", dark=False)
    rows = [{"检查层": "vision", "处置": "block", "商品数": 2},
            {"检查层": "size_unit", "处置": "hold", "商品数": 1}]
    assert sum(row["商品数"] for row in rows) == 3
    chart = compliance_chart(rows).to_dict()
    assert chart["encoding"]["color"]["scale"]["domain"] == ["block", "hold"]


def test_thumbnail_reads_only_given_small_image(tmp_path):
    image = tmp_path / "sample.jpg"
    image.write_bytes(b"thumbnail")
    assert thumbnail_url(image).startswith("data:image/jpeg;base64,")
    assert thumbnail_url(tmp_path / "missing.jpg") is None
