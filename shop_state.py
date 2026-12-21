"""店铺管理会话状态：统一管理 6 店及演示绑定店铺、批量操作与活动时间线，仅存 session_state。"""
from datetime import datetime

PLATFORMS = ("SHEIN", "Temu", "亚马逊", "速卖通")

DEFAULT_STORE_POSITIONS = {
    "店1": "节日主题店",
    "店2": "日常家居店",
    "店3": "派对布置店",
    "店4": "婚礼花艺店",
    "店5": "摄影棚拍店",
    "店6": "季节限定店",
}


def _ts(now=None):
    if now is None:
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(now, datetime):
        return now.strftime("%Y-%m-%d %H:%M:%S")
    return str(now)


def init_shop_state(db_slots, existing_state=None):
    """基于数据库真实占位槽位初始化或补齐会话店铺状态。"""
    state = dict(existing_state or {})
    for slot in db_slots:
        sid = slot["店铺"]
        if sid not in state:
            pos = DEFAULT_STORE_POSITIONS.get(sid, "综合主题店")
            state[sid] = {
                "id": sid,
                "name": sid,
                "platform": "SHEIN",
                "position": pos,
                "enabled": True,
                "connection_status": "已连接",
                "is_demo_bound": False,
                "daily_cap": 20,
                "events": [
                    {"time": "2026-12-20 01:11", "tone": "green", "title": f"完成 {slot['分配记录数']} 款商品分配", "detail": f"{pos} · store_assignments 已入库"},
                    {"time": "2026-12-20 01:10", "tone": "purple", "title": "合规预检通过", "detail": "已拦截高风险侵权款，仅放行合规商品入店"},
                    {"time": "2026-12-20 01:08", "tone": "green", "title": f"店铺已连接（{pos}）", "detail": "平台通道状态正常，自动上新已就绪"},
                ],
            }
        elif "events" not in state[sid]:
            state[sid]["events"] = []
        if "daily_cap" not in state[sid]:
            state[sid]["daily_cap"] = 20
    return state


def _add_event(shop, tone, title, detail, now=None):
    events = list(shop.get("events", []))
    events.insert(0, {"time": _ts(now)[5:16], "tone": tone, "title": title, "detail": detail})
    shop["events"] = events[:12]


def bind_demo_shop(state, *, platform, name="", position="", daily_cap=20, now=None):
    """云端演示版绑定店铺：生成占位店铺卡并标注演示绑定，不填真密钥、不调外部接口。"""
    if platform not in PLATFORMS:
        raise ValueError(f"不支持的平台：{platform}")
    updated = {k: dict(v) for k, v in (state or {}).items()}
    next_num = 1
    while f"店{next_num}" in updated:
        next_num += 1
    sid = f"店{next_num}"
    clean_name = (name or "").strip() or f"{sid}（{platform}）"
    clean_pos = (position or "").strip() or "综合主题店"
    cap = max(5, min(100, int(daily_cap or 20)))
    shop = {
        "id": sid,
        "name": clean_name,
        "platform": platform,
        "position": clean_pos,
        "enabled": True,
        "connection_status": "已连接",
        "is_demo_bound": True,
        "daily_cap": cap,
        "events": [],
    }
    _add_event(shop, "purple", f"完成 {platform} 店铺绑定", f"{clean_pos} · 四步向导已确认", now=now)
    updated[sid] = shop
    return updated, sid


def toggle_shop_enabled(state, shop_id, *, now=None):
    """启用或停用指定店铺（会话内状态）。"""
    updated = {k: dict(v) for k, v in (state or {}).items()}
    if shop_id not in updated:
        raise KeyError(f"未找到店铺：{shop_id}")
    updated[shop_id]["enabled"] = not updated[shop_id]["enabled"]
    label = "已启用" if updated[shop_id]["enabled"] else "已停用"
    _add_event(updated[shop_id], "green" if updated[shop_id]["enabled"] else "yellow",
               f"状态切换：{label}", "会话内操作，刷新后恢复默认", now=now)
    return updated


def batch_set_enabled(state, shop_ids, enabled, *, now=None):
    """批量启用或停用多个店铺。"""
    updated = {k: dict(v) for k, v in (state or {}).items()}
    for sid in shop_ids:
        if sid in updated and updated[sid].get("enabled") != enabled:
            updated[sid]["enabled"] = bool(enabled)
            label = "批量启用" if enabled else "批量停用"
            _add_event(updated[sid], "green" if enabled else "yellow",
                       label, f"共 {len(shop_ids)} 店协同操作（会话内）", now=now)
    return updated


def update_shop_position(state, shop_id, new_position, *, now=None):
    """修改店铺定位标签（会话内状态）。"""
    updated = {k: dict(v) for k, v in (state or {}).items()}
    if shop_id not in updated:
        raise KeyError(f"未找到店铺：{shop_id}")
    pos = (new_position or "").strip() or "定位占位"
    updated[shop_id]["position"] = pos
    _add_event(updated[shop_id], "purple", f"定位更新为「{pos}」", "会话内保存，未写入数据库", now=now)
    return updated


def batch_update_position(state, shop_ids, new_position, *, now=None):
    """批量更新多店定位标签。"""
    updated = state
    for sid in shop_ids:
        if sid in updated:
            updated = update_shop_position(updated, sid, new_position, now=now)
    return updated


def merged_shop_cards(state, db_slots, *, blocked_total=0, held_total=0):
    """合并真实 DB 分配记录数与会话店铺状态，并附带分项演示指标。"""
    alloc_map = {slot["店铺"]: slot["分配记录数"] for slot in db_slots}
    total_shops = max(1, len(state or {}))
    cards = []
    for idx, (sid, meta) in enumerate((state or {}).items()):
        allocated = alloc_map.get(sid, 0)
        cap = int(meta.get("daily_cap") or 20)
        # 已拦截/待人工按真实总数均摊到当前 6 店做演示展示（不编造虚假数据库记录）
        b_share = blocked_total // 6 + (1 if idx < blocked_total % 6 else 0) if not meta.get("is_demo_bound") else 0
        h_share = held_total // 6 + (1 if idx < held_total % 6 else 0) if not meta.get("is_demo_bound") else 0
        base_health = 92 if meta.get("enabled", True) else 64
        exposure = [48, 56, 52, 68, 74, 82] if idx % 2 == 0 else [42, 50, 62, 58, 71, 79]
        conv = [36, 42, 46, 50, 58, 66] if idx % 2 == 0 else [40, 44, 48, 55, 61, 64]
        comp = [90, 94, 92, 96, 98, 100] if meta.get("enabled", True) else [70, 68, 65, 64, 62, 64]
        cards.append({
            **meta,
            "allocated": allocated,
            "daily_cap": cap,
            "progress_pct": min(100, round(100 * allocated / cap)) if cap else 0,
            "blocked_est": b_share,
            "held_est": h_share,
            "health_score": base_health if total_shops else 0,
            "spark_exposure": exposure,
            "spark_conv": conv,
            "spark_compliance": comp,
            "status_label": "已停用" if not meta.get("enabled", True) else (
                "已绑定" if meta.get("is_demo_bound") else "已连接"
            ),
        })
    return cards
