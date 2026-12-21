"""上架任务与全站中文色标映射测试：确保用户可见文本不泄漏内部编码。"""
from dashboard_visuals import badge_style, badge_text, format_task_stage, risk_badge, stage_label


ALL_TASK_STAGES = [
    ("done:pass:export", "🟢 已导出"),
    ("done:block:vision", "🔴 已拦截·视觉合规"),
    ("done:block:price_floor", "🔴 已拦截·低于底价"),
    ("done:block:authorization_missing", "🔴 已拦截·授权缺失"),
    ("done:block:authorization_mismatch", "🔴 已拦截·授权不符"),
    ("done:hold:material_missing", "🟡 待人工·材质缺失"),
    ("done:hold:pricing_above_band", "🟡 待人工·定价超价带"),
    ("done:hold:season_window", "🟡 待人工·季节窗口"),
    ("done:hold:size_unit", "🟡 待人工·尺寸单位"),
]


def test_task_stage_maps_to_chinese_badges_without_internal_codes():
    for raw, expected in ALL_TASK_STAGES:
        label = format_task_stage(raw)
        assert label == expected
        for forbidden in ("done:", "pass", "block", "hold"):
            assert forbidden not in label
        assert "color:" in badge_style(label, dark=False)
        assert "color:" in badge_style(label, dark=True)


def test_risk_and_disposition_badges_use_chinese_labels():
    assert risk_badge("low") == "🟢 低"
    assert risk_badge("medium") == "🟡 中"
    assert risk_badge("high") == "🔴 高"
    assert "color:" in badge_style(risk_badge("high"), dark=False)
    assert badge_text("skip") == "⚪ 已跳过"
    assert stage_label("pricing_above_band") == "定价超价带"
    assert stage_label("authorization_mismatch") == "授权不符"
