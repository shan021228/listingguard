"""店铺管理会话状态：统一管理 6 店及演示绑定店铺，仅存 session_state 不写库不调外部接口。"""

PLATFORMS = ("SHEIN", "Temu", "亚马逊", "速卖通")


def init_shop_state(db_slots, existing_state=None):
    """基于数据库真实占位槽位初始化或补齐会话店铺状态。"""
    state = dict(existing_state or {})
    for slot in db_slots:
        sid = slot["店铺"]
        if sid not in state:
            state[sid] = {
                "id": sid,
                "name": sid,
                "platform": "SHEIN",
                "position": "定位占位",
                "enabled": True,
                "connection_status": "演示连接",
                "is_demo_bound": False,
            }
    return state


def bind_demo_shop(state, *, platform, name="", position=""):
    """云端演示版绑定店铺：生成占位店铺卡并标注演示绑定，不填真密钥、不调外部接口。"""
    if platform not in PLATFORMS:
        raise ValueError(f"不支持的平台：{platform}")
    updated = {k: dict(v) for k, v in (state or {}).items()}
    next_num = 1
    while f"店{next_num}" in updated:
        next_num += 1
    sid = f"店{next_num}"
    clean_name = (name or "").strip() or f"{sid}（{platform}）"
    clean_pos = (position or "").strip() or "定位占位"
    updated[sid] = {
        "id": sid,
        "name": clean_name,
        "platform": platform,
        "position": clean_pos,
        "enabled": True,
        "connection_status": "演示绑定",
        "is_demo_bound": True,
    }
    return updated, sid


def toggle_shop_enabled(state, shop_id):
    """启用或停用指定店铺（会话内状态）。"""
    updated = {k: dict(v) for k, v in (state or {}).items()}
    if shop_id not in updated:
        raise KeyError(f"未找到店铺：{shop_id}")
    updated[shop_id]["enabled"] = not updated[shop_id]["enabled"]
    return updated


def update_shop_position(state, shop_id, new_position):
    """修改店铺定位标签（会话内状态）。"""
    updated = {k: dict(v) for k, v in (state or {}).items()}
    if shop_id not in updated:
        raise KeyError(f"未找到店铺：{shop_id}")
    updated[shop_id]["position"] = (new_position or "").strip() or "定位占位"
    return updated


def merged_shop_cards(state, db_slots):
    """合并真实 DB 分配记录数与会话店铺状态，供首页与店铺管理页共同消费。"""
    alloc_map = {slot["店铺"]: slot["分配记录数"] for slot in db_slots}
    cards = []
    for sid, meta in (state or {}).items():
        cards.append({
            **meta,
            "allocated": alloc_map.get(sid, 0),
            "status_label": "已停用" if not meta.get("enabled", True) else (
                "演示绑定" if meta.get("is_demo_bound") else "就绪"
            ),
        })
    return cards
