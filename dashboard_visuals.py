"""工作台展示专用数据变换；只读输入，不修改评测结果。"""
from collections import Counter
from pathlib import Path
import base64


COLORS = {"pass": "#35C98A", "block": "#FF6B73", "hold": "#F4C95D",
          "low": "#35C98A", "medium": "#F4C95D", "high": "#FF6B73"}
LIGHT_TEXT = {"pass": "#08724F", "block": "#B4232A", "hold": "#8A5A00",
              "low": "#08724F", "medium": "#8A5A00", "high": "#B4232A"}
LABELS = {"pass": "● 已导出", "block": "● 已拦截", "hold": "● 待处理",
          "low": "● 低风险", "medium": "● 中风险", "high": "● 高风险"}


def badge_text(value):
    return LABELS.get(value, value or "—")


def badge_style(value, *, dark=True):
    """仅改变单元格视觉，不改变底层处置字段。"""
    raw = next((key for key, label in LABELS.items() if label == value), value)
    color = (COLORS if dark else LIGHT_TEXT).get(raw)
    return f"color: {color}; font-weight: 700;" if color else ""


def styled_rows(rows, badge_columns):
    import pandas as pd  # Streamlit 已依赖 pandas，演示版无需额外安装。
    import streamlit as st
    frame = pd.DataFrame(rows)
    for column in badge_columns:
        if column in frame:
            frame[column] = frame[column].map(badge_text)
    dark = st.context.theme.type != "light"
    return frame.style.map(lambda value: badge_style(value, dark=dark),
                           subset=[c for c in badge_columns if c in frame]) if not frame.empty else frame


def thumbnail_url(path, decision):
    """SVG 外框包住现有缩略图，边框由处置决定；缺图则保留空位。"""
    path = Path(path)
    if not path.is_file():
        return None
    color = COLORS.get(decision, "#65748B")
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="68" height="68" viewBox="0 0 68 68">'
           f'<rect width="68" height="68" rx="12" fill="#182231"/>'
           f'<image href="data:image/jpeg;base64,{encoded}" x="3" y="3" width="62" height="62" '
           f'preserveAspectRatio="xMidYMid slice"/>'
           f'<rect x="1.5" y="1.5" width="65" height="65" rx="11" fill="none" '
           f'stroke="{color}" stroke-width="3"/></svg>')
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode("ascii")


def donut_options(items):
    counts = Counter(item["decision"] for item in items)
    order = [("pass", "已导出"), ("block", "已拦截"), ("hold", "待处理")]
    return {"tooltip": {"trigger": "item"},
            "legend": {"bottom": 0},
            "series": [{"type": "pie", "radius": ["54%", "76%"], "center": ["50%", "45%"],
                        "label": {"show": False},
                        "data": [{"name": label, "value": counts[key], "itemStyle": {"color": COLORS[key]}}
                                 for key, label in order]}]}


def bar_options(labels, values, *, horizontal=False, color="#6EA8FE", max_value=None):
    axis = {"type": "category", "data": labels, "axisLabel": {"interval": 0}}
    value_axis = {"type": "value", "max": max_value} if max_value else {"type": "value"}
    series_data = ([{"value": value, "itemStyle": {"color": shade}}
                    for value, shade in zip(values, color)] if isinstance(color, list) else values)
    return {"tooltip": {"trigger": "axis"}, "grid": {"left": 125 if horizontal else 36,
            "right": 28, "top": 14, "bottom": 42, "containLabel": True},
            "xAxis": value_axis if horizontal else axis,
            "yAxis": axis if horizontal else value_axis,
            "series": [{"type": "bar", "data": series_data, "barMaxWidth": 30,
                        "itemStyle": {} if isinstance(color, list) else {"color": color}, "label": {"show": True,
                        "position": "right" if horizontal else "top"}}]}


def theme_counts(items, products):
    return Counter(products.get(item["id"], {}).get("theme") or "未填主题" for item in items)


def group_accuracy(items):
    rows = []
    for group in ("A", "B", "C"):
        subset = [item for item in items if item.get("group") == group]
        correct = sum(item["decision"] == item["expected"] for item in subset)
        rows.append({"group": group, "correct": correct, "total": len(subset),
                     "rate": round(100 * correct / len(subset), 1) if subset else 0})
    return rows
