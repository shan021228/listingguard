"""上新入口服务：自然语言对话找品（演示候选数据）与审核任务衔接。

公开只读演示版仅操作内存字典与 st.session_state，绝不写数据库、绝不改 results.json、绝不调用模型。
接口预留：后续可将 PLACEHOLDER_CANDIDATES 替换为供应商货盘 API 或合规的商品数据接口（禁止爬取第三方平台绕过条款）。
"""
from datetime import datetime
from decimal import Decimal
import json
from pathlib import Path
import re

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

DEMO_SOURCE_LABEL = "演示候选数据 · 占位货盘接口"

# 占位候选池（仅用于上新入口演示；图片读取 demo_images/；不代表真实在售信息）。
PLACEHOLDER_CANDIDATES = (
    {
        "id": "CAND-01",
        "title": "南瓜蜘蛛网背景布",
        "theme": "万圣节",
        "style": "南瓜蜘蛛网",
        "tags": ("万圣节", "南瓜", "拍照", "背景布", "派对", "装饰"),
        "price_yuan": 28,
        "cost_yuan": 14,
        "size": "150x210cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E01_南瓜蜘蛛网.jpg",
    },
    {
        "id": "CAND-02",
        "title": "圣诞树雪花背景布",
        "theme": "圣诞节",
        "style": "圣诞树雪花",
        "tags": ("圣诞节", "圣诞", "雪花", "拍照", "背景布", "摄影"),
        "price_yuan": 32,
        "cost_yuan": 16,
        "size": "150x210cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E06_圣诞树雪花.jpg",
    },
    {
        "id": "CAND-03",
        "title": "生日气球背景布",
        "theme": "日常",
        "style": "生日气球",
        "tags": ("日常", "生日", "气球", "拍照", "背景布", "派对"),
        "price_yuan": 24,
        "cost_yuan": 12,
        "size": "150x210cm",
        "material": "乙烯基",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E05_生日气球.jpg",
    },
    {
        "id": "CAND-04",
        "title": "婚礼花墙背景布",
        "theme": "婚礼花墙",
        "style": "婚礼花墙",
        "tags": ("婚礼", "花墙", "拍照", "背景布", "摄影", "装饰"),
        "price_yuan": 38,
        "cost_yuan": 20,
        "size": "210x150cm",
        "material": "棉布",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E09_婚礼花墙.jpg",
    },
    {
        "id": "CAND-05",
        "title": "姜饼屋圣诞背景布",
        "theme": "圣诞节",
        "style": "姜饼屋",
        "tags": ("圣诞节", "圣诞", "姜饼", "拍照", "背景布", "摄影"),
        "price_yuan": 26,
        "cost_yuan": 13,
        "size": "180x120cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E15_姜饼屋.jpg",
    },
    {
        "id": "CAND-06",
        "title": "热带绿叶背景布",
        "theme": "日常",
        "style": "热带绿叶",
        "tags": ("日常", "热带", "绿叶", "拍照", "背景布", "简约"),
        "price_yuan": 22,
        "cost_yuan": 11,
        "size": "150x210cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E17_热带绿叶.jpg",
    },
    {
        "id": "CAND-07",
        "title": "圣诞雪人背景布",
        "theme": "圣诞节",
        "style": "圣诞雪人",
        "tags": ("圣诞节", "圣诞", "雪人", "拍照", "背景布", "摄影"),
        "price_yuan": 29,
        "cost_yuan": 14,
        "size": "150x210cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E26_圣诞雪人.jpg",
    },
    {
        "id": "CAND-08",
        "title": "女巫帽万圣背景布",
        "theme": "万圣节",
        "style": "女巫帽",
        "tags": ("万圣节", "女巫", "拍照", "背景布", "派对", "便宜"),
        "price_yuan": 21,
        "cost_yuan": 10,
        "size": "150x210cm",
        "material": "涤纶",
        "source": DEMO_SOURCE_LABEL,
        "image_file": "E13_女巫帽.jpg",
    },
)

THEME_KEYWORDS = (
    ("圣诞节", ("圣诞节", "圣诞", "雪花", "雪人", "姜饼")),
    ("万圣节", ("万圣节", "万圣", "南瓜", "女巫", "蜘蛛", "幽灵")),
    ("婚礼花墙", ("婚礼", "花墙", "花环")),
    ("日常", ("生日", "气球", "热带", "绿叶", "日常")),
)
SCENE_KEYWORDS = ("拍照", "摄影", "派对", "装饰", "简约", "背景布")
CONFIRM_PATTERN = re.compile(r"(是这个|就这个|就是它|确认入选|确认|就要这个|就选|选好了|可以的|可以)")
REJECT_PATTERN = re.compile(r"(不是|不要|换一批|换个|换一款|不喜欢|不合适|重新找|重搜)")
CHEAPER_PATTERN = re.compile(r"(太贵|更便宜|便宜点|便宜些|再便宜|低价|降价)")
PRICE_MAX_PATTERN = re.compile(r"(?:不超过|低于|最多|预算|以内|以下)?\s*(\d+(?:\.\d+)?)\s*(?:元|块)?\s*(?:以内|以下|内|左右)?")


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
    gap = (low_d - price_d) if price_d < low_d else (price_d - high_d)
    span = max(Decimal("10"), high_d - low_d)
    return max(Decimal("0"), Decimal("60") - (gap / span) * Decimal("60")).quantize(Decimal("0.1"))


def _extract_price_max(text):
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(?:元|块|rmb|¥)", text, re.IGNORECASE):
        return float(m.group(1))
    m2 = re.search(r"(?:不超过|低于|最多|预算)\s*(\d+(?:\.\d+)?)", text)
    if m2:
        return float(m2.group(1))
    m3 = re.search(r"(\d+(?:\.\d+)?)\s*(?:以内|以下|内)", text)
    if m3:
        return float(m3.group(1))
    return None


def parse_intake_intent(text, prev_state=None):
    """确定性自然语言意图解析（不调模型、可离线单测）。"""
    prev = prev_state or {}
    clean = (text or "").strip()
    if not clean:
        return {"action": "empty"}

    detected_theme = None
    for theme_name, kws in THEME_KEYWORDS:
        if any(kw in clean for kw in kws):
            detected_theme = theme_name
            break

    explicit_max = _extract_price_max(clean)
    wants_cheaper = bool(CHEAPER_PATTERN.search(clean))
    is_reject = bool(REJECT_PATTERN.search(clean))
    is_confirm = bool(CONFIRM_PATTERN.search(clean)) and not is_reject and not wants_cheaper and not detected_theme and explicit_max is None

    if is_confirm and prev.get("last_candidates"):
        return {"action": "confirm"}

    theme = detected_theme if detected_theme else prev.get("theme", "全部")
    # 换主题时重置排除列表，保留其他新条件
    exclude_ids = set() if (detected_theme and detected_theme != prev.get("theme")) else set(prev.get("exclude_ids", []))
    prev_shown = prev.get("last_candidates", [])

    price_max = explicit_max if explicit_max is not None else prev.get("price_max")
    if wants_cheaper:
        if prev_shown:
            # 以当前最高价为基准向下收紧，确保能筛出更便宜的款
            cur_max = max(c["price_yuan"] for c in prev_shown)
            cur_min = min(c["price_yuan"] for c in prev_shown)
            price_max = max(15.0, float(cur_max - 1) if cur_max > cur_min else float(cur_min - 3))
        elif price_max is not None:
            price_max = max(15.0, float(price_max) - 5.0)
        else:
            price_max = 26.0

    if is_reject and not detected_theme and explicit_max is None and not wants_cheaper:
        for cand in prev_shown:
            exclude_ids.add(cand["id"])

    keywords = [kw for kw in SCENE_KEYWORDS if kw in clean]
    if not keywords:
        keywords = list(prev.get("keywords", []))

    return {
        "action": "search",
        "theme": theme,
        "price_max": price_max,
        "keywords": keywords,
        "exclude_ids": sorted(exclude_ids),
        "is_reject": is_reject,
        "wants_cheaper": wants_cheaper,
    }


def search_demo_catalog(intent, *, candidates=None, trend_path=TREND_DATA, limit=3):
    """按解析后的主题、价格上限、场景关键词筛选占位候选池并返回匹配理由。"""
    pool = PLACEHOLDER_CANDIDATES if candidates is None else candidates
    heat_map = _load_trend_heat(trend_path)
    theme = intent.get("theme", "全部")
    price_max = intent.get("price_max")
    exclude_ids = set(intent.get("exclude_ids", []))
    keywords = intent.get("keywords", [])

    matched = []
    for raw in pool:
        if raw["id"] in exclude_ids:
            continue
        if theme != "全部" and raw["theme"] != theme:
            continue
        if price_max is not None and raw["price_yuan"] > price_max:
            continue
        tags = raw.get("tags", ())
        kw_hits = [kw for kw in keywords if kw in tags or kw in raw["title"]]
        trend_score = float((Decimal(str(heat_map.get(raw["theme"], 0.6))) * Decimal("100")).quantize(Decimal("0.1")))
        reasons = []
        if theme != "全部":
            reasons.append(f"主题匹配「{theme}」")
        if price_max is not None:
            reasons.append(f"¥{raw['price_yuan']} ≤ ¥{price_max:g}")
        if kw_hits:
            reasons.append(f"适配{'/'.join(kw_hits[:2])}")
        if not reasons:
            reasons.append(f"演示货盘 {raw['theme']} 热卖占位款")
        matched.append({
            **raw,
            "match_reason": " · ".join(reasons),
            "source": raw.get("source", DEMO_SOURCE_LABEL),
            "data_status": "演示候选数据",
            "kw_hits": len(kw_hits),
            "trend_score": trend_score,
        })

    # 关键词命中优先，价格更低优先（更便宜请求时更直观），再按趋势分排序
    if intent.get("wants_cheaper"):
        matched.sort(key=lambda x: (x["price_yuan"], -x["kw_hits"], -x["trend_score"], x["id"]))
    else:
        matched.sort(key=lambda x: (-x["kw_hits"], -x["trend_score"], x["price_yuan"], x["id"]))
    return matched[:limit]


def search_candidates(theme="全部", season_window="14-45 天（当季）", price_min=20, price_max=40,
                      *, candidates=None, trend_path=TREND_DATA):
    """兼容评分检索：按趋势40% / 季节35% / 价带25%对占位候选池打分排序。"""
    pool = PLACEHOLDER_CANDIDATES if candidates is None else candidates
    heat_map = _load_trend_heat(trend_path)
    season_base = SEASON_WINDOW_SCORES.get(season_window, Decimal("70"))
    results = []
    for raw in pool:
        if theme and theme != "全部" and raw["theme"] != theme:
            continue
        trend_raw = Decimal(str(heat_map.get(raw["theme"], 0.6)))
        trend_score = (trend_raw * Decimal("100")).quantize(Decimal("0.1"))
        season_score = max(season_base, Decimal("78")) if raw["theme"] == "日常" else season_base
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
            "data_status": "演示候选数据",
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
    """勾选或对话确认候选后，生成进入审核流水线的会话任务。"""
    tasks = list(existing_tasks or [])
    created_ids = []
    ts = _timestamp(now)
    for cand in selected_candidates:
        tid = _next_task_id(tasks)
        tasks.append({
            "id": tid,
            "source": "对话找品",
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
            "note": cand.get("match_reason") or "演示候选数据 · 待预检",
            "image_name": cand.get("image_file", ""),
            "created_at": ts,
        })
        created_ids.append(tid)
    return tasks, created_ids


def create_upload_task(*, title, material, size, filename="", theme="日常",
                       readonly=True, existing_tasks=None, now=None):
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


def handle_intake_message(text, chat_state, *, existing_tasks=None, now=None):
    """处理一条对话消息，返回 (new_chat_state, updated_tasks, assistant_msg)。"""
    state = dict(chat_state or {})
    messages = list(state.get("messages", []))
    tasks = list(existing_tasks or [])
    ts = _timestamp(now)

    intent = parse_intake_intent(text, state)
    if intent["action"] == "empty":
        return state, tasks, None

    messages.append({"role": "user", "text": text.strip(), "ts": ts})

    if intent["action"] == "confirm":
        last_cands = state.get("last_candidates", [])
        chosen = last_cands[:1]
        tasks, created_ids = create_sourcing_tasks(chosen, existing_tasks=tasks, now=ts)
        reply = {
            "role": "assistant",
            "text": f"已确认入选「{chosen[0]['title']}」，已生成任务 {'、'.join(created_ids)} 并进入合规预检 → 类目属性 → 定价 → 人工审批 → 导出流程（见「上架任务」页）。",
            "candidates": [],
            "created_ids": created_ids,
            "ts": ts,
        }
        messages.append(reply)
        state["messages"] = messages
        state["last_created"] = created_ids
        return state, tasks, reply

    # 搜索 / 重搜
    found = search_demo_catalog(intent)
    criteria = []
    if intent["theme"] != "全部":
        criteria.append(f"主题：{intent['theme']}")
    if intent["price_max"] is not None:
        criteria.append(f"≤ ¥{intent['price_max']:g}")
    if intent["keywords"]:
        criteria.append(f"场景：{'/'.join(intent['keywords'])}")
    criteria_str = "，".join(criteria) if criteria else "全部主题"

    if found:
        reply_text = f"按「{criteria_str}」找到 {len(found)} 款候选（演示候选数据）："
    else:
        reply_text = f"当前演示候选池中暂无符合「{criteria_str}」的其他商品，可放宽预算、换个主题或点「清空重来」。"

    reply = {
        "role": "assistant",
        "text": reply_text,
        "candidates": found,
        "ts": ts,
    }
    messages.append(reply)
    state.update({
        "messages": messages,
        "theme": intent["theme"],
        "price_max": intent["price_max"],
        "keywords": intent["keywords"],
        "exclude_ids": intent["exclude_ids"],
        "last_candidates": found,
    })
    return state, tasks, reply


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
