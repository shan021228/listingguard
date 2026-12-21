"""上新入口服务：需求找品（占位候选池）与上传设计（规则闸门演示 / 会话任务）。

公开只读演示版仅操作内存字典与 st.session_state，绝不写数据库、绝不改 results.json、绝不调用模型。
接口预留：后续可将 PLACEHOLDER_CANDIDATES 替换为供应商货盘 / 竞品数据查询函数。
"""
from datetime import datetime
from decimal import Decimal
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TREND_DATA = ROOT / "data" / "trend_placeholder.json"
PRICE_DATA = ROOT / "data" / "price_band_placeholder.json"

PIPELINE_STAGES = ("合规预检", "类目属性", "定价", "人工审批", "已导出")
STAGE_HUMAN_NODE = {
    "合规预检": "选品确认",
    "类目属性": "—",
    "定价": "定价确认",
    "人工审批": "发布前审批",
    "已导出": "—",
    "已拦截": "—",
}
INTAKE_STAGE_BADGES = {
    "合规预检": "🟡 合规预检",
    "类目属性": "🟣 类目属性",
    "定价": "🟣 定价",
    "人工审批": "🟡 人工审批",
    "已导出": "🟢 已导出",
    "已拦截": "🔴 已拦截",
}
SEASON_WINDOW_SCORES = {
    "14-45 天（当季）": Decimal("92"),
    "46-90 天（预热）": Decimal("72"),
    "90 天以上（反季）": Decimal("45"),
}

# 占位候选池（仅用于上新入口演示；图片读取 demo_images/；不代表真实市场效果）。
PLACEHOLDER_CANDIDATES = (
    {
        "id": "CAND-01",
        "title": "南瓜蜘蛛网背景布",
        "theme": "万圣节",
        "style": "南瓜蜘蛛网",
        "price_yuan": 28,
        "cost_yuan": 14,
        "size": "150x210cm",
        "material": "涤纶",
        "image_file": "E01_南瓜蜘蛛网.jpg",
    },
    {
        "id": "CAND-02",
        "title": "圣诞树雪花背景布",
        "theme": "圣诞节",
        "style": "圣诞树雪花",
        "price_yuan": 32,
        "cost_yuan": 16,
        "size": "150x210cm",
        "material": "涤纶",
        "image_file": "E06_圣诞树雪花.jpg",
    },
    {
        "id": "CAND-03",
        "title": "生日气球背景布",
        "theme": "日常",
        "style": "生日气球",
        "price_yuan": 24,
        "cost_yuan": 12,
        "size": "150x210cm",
        "material": "乙烯基",
        "image_file": "E05_生日气球.jpg",
    },
    {
        "id": "CAND-04",
        "title": "婚礼花墙背景布",
        "theme": "婚礼花墙",
        "style": "婚礼花墙",
        "price_yuan": 38,
        "cost_yuan": 20,
        "size": "210x150cm",
        "material": "棉布",
        "image_file": "E09_婚礼花墙.jpg",
    },
    {
        "id": "CAND-05",
        "title": "姜饼屋圣诞背景布",
        "theme": "圣诞节",
        "style": "姜饼屋",
        "price_yuan": 30,
        "cost_yuan": 15,
        "size": "180x120cm",
        "material": "涤纶",
        "image_file": "E15_姜饼屋.jpg",
    },
    {
        "id": "CAND-06",
        "title": "热带绿叶背景布",
        "theme": "日常",
        "style": "热带绿叶",
        "price_yuan": 26,
        "cost_yuan": 13,
        "size": "150x210cm",
        "material": "涤纶",
        "image_file": "E17_热带绿叶.jpg",
    },
)


def _timestamp(now=None):
    if now is None:
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(now, datetime):
        return now.strftime("%Y-%m-%d %H:%M:%S")
    return str(now)


def _load_trend_heat(trend_path=TREND_DATA):
    data = json.loads(Path(trend_path).read_text(encoding="utf-8-sig"))
    return data.get("heat", {})


def _price_fit_score(price, low, high):
    price_d = Decimal(str(price))
    low_d = Decimal(str(low))
    high_d = Decimal(str(high))
    if high_d <= low_d:
        return Decimal("50")
    if low_d <= price_d <= high_d:
        mid = (low_d + high_d) / Decimal("2")
        half = (high_d - low_d) / Decimal("2")
        dist_ratio = abs(price_d - mid) / half if half else Decimal("0")
        return (Decimal("100") - dist_ratio * Decimal("20")).quantize(Decimal("0.1"))
    # 超出目标价带按距离线性衰减
    gap = (low_d - price_d) if price_d < low_d else (price_d - high_d)
    span = max(Decimal("10"), high_d - low_d)
    return max(Decimal("0"), Decimal("60") - (gap / span) * Decimal("60")).quantize(Decimal("0.1"))


def search_candidates(theme="全部", season_window="14-45 天（当季）", price_min=20, price_max=40,
                      *, candidates=None, trend_path=TREND_DATA):
    """按主题、季节窗口、目标价带对占位候选池打分排序（趋势40% / 季节35% / 价带25%）。"""
    pool = PLACEHOLDER_CANDIDATES if candidates is None else candidates
    heat_map = _load_trend_heat(trend_path)
    season_base = SEASON_WINDOW_SCORES.get(season_window, Decimal("70"))
    results = []
    for raw in pool:
        if theme and theme != "全部" and raw["theme"] != theme:
            continue
        trend_raw = Decimal(str(heat_map.get(raw["theme"], 0.6)))
        trend_score = (trend_raw * Decimal("100")).quantize(Decimal("0.1"))
        season_score = season_base
        if raw["theme"] == "日常":
            # 日常款不受强节日淡季惩罚
            season_score = max(season_score, Decimal("78"))
        price_score = _price_fit_score(raw["price_yuan"], price_min, price_max)
        total = (
            trend_score * Decimal("0.40")
            + season_score * Decimal("0.35")
            + price_score * Decimal("0.25")
        ).quantize(Decimal("0.1"))
        results.append({
            **raw,
            "trend_score": float(trend_score),
            "season_score": float(season_score),
            "price_score": float(price_score),
            "score": float(total),
            "data_status": "占位候选池",
        })
    return sorted(results, key=lambda x: (-x["score"], x["price_yuan"], x["id"]))


def _next_task_id(existing_tasks):
    existing = existing_tasks or []
    max_num = 0
    for task in existing:
        tid = str(task.get("id", ""))
        if tid.startswith("NEW-") and tid[4:].isdigit():
            max_num = max(max_num, int(tid[4:]))
    return f"NEW-{max_num + 1:03d}"


def check_upload_rules(title, material, size):
    """云端演示版纯规则闸门校验（不调模型、不写库）。"""
    reasons = []
    if not (title or "").strip():
        reasons.append("标题缺失")
    if not (material or "").strip():
        reasons.append("材质缺失")
    size_text = (size or "").strip().lower()
    if not size_text:
        reasons.append("尺寸缺失")
    elif not any(unit in size_text for unit in ("cm", "mm", "in", "m", "英寸", "厘米")):
        reasons.append("尺寸缺少单位")
    if reasons:
        return "hold", "medium", "规则闸门待补：" + "、".join(reasons)
    return "pass", "low", "规则闸门演示通过（未调用模型）"


def create_sourcing_tasks(selected_candidates, *, existing_tasks=None, now=None):
    """模式一：勾选占位候选并确认入选，生成进入流水线的会话任务。"""
    tasks = list(existing_tasks or [])
    created_ids = []
    ts = _timestamp(now)
    for cand in selected_candidates:
        tid = _next_task_id(tasks)
        tasks.append({
            "id": tid,
            "source": "需求找品",
            "title": cand["title"],
            "theme": cand.get("theme", ""),
            "material": cand.get("material", ""),
            "size": cand.get("size", ""),
            "price_yuan": cand.get("price_yuan"),
            "score": cand.get("score"),
            "current_stage": "合规预检",
            "human_node": STAGE_HUMAN_NODE["合规预检"],
            "risk": "low",
            "rule_decision": "pass",
            "note": "占位候选池 · 待预检",
            "image_name": cand.get("image_file", ""),
            "created_at": ts,
        })
        created_ids.append(tid)
    return tasks, created_ids


def create_upload_task(*, title, material, size, filename="", theme="日常",
                       readonly=True, existing_tasks=None, now=None):
    """模式二：上传设计表单提交后生成会话任务。"""
    tasks = list(existing_tasks or [])
    tid = _next_task_id(tasks)
    decision, risk, note = check_upload_rules(title, material, size)
    if not readonly:
        note = ("待视觉预检（本地真实模型）" if decision == "pass" else note + " · 待视觉预检")
    tasks.append({
        "id": tid,
        "source": "上传设计",
        "title": (title or "").strip() or (filename or "未命名设计"),
        "theme": theme or "日常",
        "material": (material or "").strip(),
        "size": (size or "").strip(),
        "price_yuan": None,
        "score": None,
        "current_stage": "合规预检",
        "human_node": STAGE_HUMAN_NODE["合规预检"],
        "risk": risk,
        "rule_decision": decision,
        "note": note,
        "image_name": filename or "",
        "created_at": _timestamp(now),
    })
    return tasks, tid


def advance_intake_task(tasks, task_id):
    """按 合规预检 → 类目属性 → 定价 → 人工审批 → 已导出 推进单条会话任务。"""
    updated = []
    changed = False
    for task in tasks:
        copy = dict(task)
        if copy["id"] == task_id:
            cur = copy["current_stage"]
            if cur in PIPELINE_STAGES[:-1]:
                next_stage = PIPELINE_STAGES[PIPELINE_STAGES.index(cur) + 1]
                copy["current_stage"] = next_stage
                copy["human_node"] = STAGE_HUMAN_NODE.get(next_stage, "—")
                changed = True
        updated.append(copy)
    return updated, changed


def intake_stage_badge(stage):
    return INTAKE_STAGE_BADGES.get(stage, stage or "—")
