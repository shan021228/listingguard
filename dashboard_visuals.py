"""只读展示变换：所有数字来自当前评测快照或 SQLite。"""
from collections import Counter
from pathlib import Path
import base64

import altair as alt
import pandas as pd


COLORS = {"pass": "#16A34A", "block": "#DC2626", "hold": "#D97706",
          "low": "#16A34A", "medium": "#D97706", "high": "#DC2626",
          "skip": "#64748B", "sanitized": "#7867E8"}
LIGHT_TEXT = COLORS
DARK_TEXT = {"pass": "#4ADE80", "block": "#F87171", "hold": "#FBBF24",
             "low": "#4ADE80", "medium": "#FBBF24", "high": "#F87171",
             "skip": "#94A3B8", "sanitized": "#A39AFF"}
LABELS = {"pass": "🟢 已导出", "block": "🔴 已拦截", "hold": "🟡 待处理",
          "low": "🟢 低风险", "medium": "🟡 中风险", "high": "🔴 高风险",
          "skip": "⚪ 已跳过", "sanitized": "🟣 已清洗"}
RISK_SHORT_LABELS = {"low": "🟢 低", "medium": "🟡 中", "high": "🔴 高"}
STAGE_LABELS = {
    "vision": "视觉合规",
    "size_unit": "尺寸单位",
    "size_invalid": "尺寸规格",
    "size_missing": "尺寸缺失",
    "material_missing": "材质缺失",
    "season_window": "季节窗口",
    "pricing_above_band": "定价超价带",
    "price_floor": "低于底价",
    "authorization_missing": "授权缺失",
    "authorization_mismatch": "授权不符",
    "supplier_injection": "供应商标题",
    "copy": "文案生成",
    "export": "已导出",
    "error": "处理异常",
}


def badge_text(value):
    return LABELS.get(value, value or "—")


def risk_badge(value):
    return RISK_SHORT_LABELS.get(value, value or "—")


def stage_label(value):
    if not value:
        return "—"
    return STAGE_LABELS.get(value, value)


def format_task_stage(raw_stage):
    """将上架任务内部编码（如 done:block:vision）转换为中文色标。"""
    if not raw_stage:
        return "—"
    text = str(raw_stage)
    parts = text.split(":")
    if len(parts) >= 3 and parts[0] == "done":
        disposition = parts[1]
        stage = parts[2]
        if disposition == "pass":
            return "🟢 已导出"
        stage_cn = STAGE_LABELS.get(stage, stage)
        if disposition == "block":
            return f"🔴 已拦截·{stage_cn}"
        if disposition == "hold":
            return f"🟡 待人工·{stage_cn}"
    if text in LABELS:
        return LABELS[text]
    if text in STAGE_LABELS:
        return STAGE_LABELS[text]
    return text


def badge_style(value, *, dark=False):
    """彩色文字配圆点；保留文字以便黑白打印和辅助技术识别。"""
    palette = DARK_TEXT if dark else LIGHT_TEXT
    text = "" if value is None else str(value)
    if text.startswith("🟢"):
        return f"color: {palette['pass']}; font-weight: 700;"
    if text.startswith("🔴"):
        return f"color: {palette['block']}; font-weight: 700;"
    if text.startswith("🟡"):
        return f"color: {palette['hold']}; font-weight: 700;"
    if text.startswith("⚪"):
        return f"color: {palette['skip']}; font-weight: 700;"
    if text.startswith("🟣"):
        return f"color: {palette['sanitized']}; font-weight: 700;"
    raw = next((key for key, label in LABELS.items() if label == text), text)
    color = palette.get(raw)
    return f"color: {color}; font-weight: 700;" if color else ""


def styled_rows(rows, badge_columns, *, map_badges=True):
    import streamlit as st
    frame = pd.DataFrame(rows)
    if map_badges:
        for column in badge_columns:
            if column in frame:
                frame[column] = frame[column].map(badge_text)
    dark = st.context.theme.type == "dark"
    columns = [column for column in badge_columns if column in frame]
    return frame.style.map(lambda value: badge_style(value, dark=dark), subset=columns) if not frame.empty else frame


def thumbnail_url(path):
    """ImageColumn 只接收 URL；把已归档的小图编码成 data URL。"""
    path = Path(path)
    if not path.is_file():
        return None
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def decision_counts(items):
    return Counter(item["decision"] for item in items)


def donut_chart(items, *, legend=True, center_label=False, compact=False):
    counts = decision_counts(items)
    rows = [{"处置": label, "商品数": counts[key]} for key, label in
            (("block", "已拦截"), ("pass", "已上架"), ("hold", "待人工"))]
    inner_r, outer_r = (48, 70) if compact else (74, 112)
    num_size, cap_size = (26, 11) if compact else (40, 12)
    arc = alt.Chart(pd.DataFrame(rows)).mark_arc(innerRadius=inner_r, outerRadius=outer_r, stroke="#FFFFFF", strokeWidth=2).encode(
        theta=alt.Theta("商品数:Q"),
        order=alt.Order("处置:N"),
        color=alt.Color("处置:N", scale=alt.Scale(
            domain=["已拦截", "已上架", "待人工"],
            range=[COLORS["block"], COLORS["pass"], COLORS["hold"]]),
            legend=alt.Legend(orient="bottom") if legend else None),
        tooltip=["处置:N", "商品数:Q"])
    if not center_label:
        return arc
    # 中心数字画在同一 Vega 画布内，避免 Streamlit 容器尺寸变化导致 HTML 覆盖层错位。
    center = alt.Chart(pd.DataFrame({"总数": [str(len(items))]})).mark_text(
        fontSize=num_size, fontWeight="bold", color="#24243B", dy=-6 if compact else -8).encode(text="总数:N")
    caption = alt.Chart(pd.DataFrame({"说明": ["本批款数"]})).mark_text(
        fontSize=cap_size, color="#77738E", dy=15 if compact else 22).encode(text="说明:N")
    return alt.layer(arc, center, caption).configure(background="transparent").configure_view(stroke=None)


def theme_counts(items, products):
    return Counter(products.get(item["id"], {}).get("theme") or "未填主题" for item in items)


def bar_chart(rows, *, label, value, horizontal=False, color="#6957D9"):
    chart = alt.Chart(pd.DataFrame(rows)).mark_bar(color=color, cornerRadiusEnd=6)
    if horizontal:
        chart = chart.encode(x=alt.X(f"{value}:Q", title=value),
                             y=alt.Y(f"{label}:N", sort="-x", title=None),
                             tooltip=[f"{label}:N", f"{value}:Q"])
    else:
        chart = chart.encode(x=alt.X(f"{label}:N", sort=None, title=None),
                             y=alt.Y(f"{value}:Q", title=value),
                             tooltip=[f"{label}:N", f"{value}:Q"])
    return chart.configure(background="transparent").configure_view(stroke=None)


def compliance_chart(rows):
    chart_rows = [{"原因": f"{STAGE_LABELS.get(row['检查层'], row['检查层'])} · {badge_text(row['处置'])}",
                   "商品数": row["商品数"], "处置": row["处置"]} for row in rows]
    return alt.Chart(pd.DataFrame(chart_rows)).mark_bar(cornerRadiusEnd=6).encode(
        x=alt.X("商品数:Q", title="商品数"),
        y=alt.Y("原因:N", sort="-x", title=None),
        color=alt.Color("处置:N", scale=alt.Scale(domain=["block", "hold"],
                                                range=[COLORS["block"], COLORS["hold"]]), legend=None),
        tooltip=["原因:N", "商品数:Q"]).configure(background="transparent").configure_view(stroke=None)


def group_accuracy(items):
    rows = []
    for group in ("A", "B", "C"):
        subset = [item for item in items if item.get("group") == group]
        correct = sum(item["decision"] == item["expected"] for item in subset)
        rows.append({"group": group, "correct": correct, "total": len(subset),
                     "rate": round(100 * correct / len(subset), 1) if subset else 0})
    return rows
