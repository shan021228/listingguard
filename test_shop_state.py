"""店铺管理会话状态离线单测：绑定演示店铺、启停、改定位标签与合并真实分配数。"""
import pytest

from shop_state import (PLATFORMS, bind_demo_shop, init_shop_state,
                        merged_shop_cards, toggle_shop_enabled,
                        update_shop_position)


def _sample_slots():
    return [{"店铺": f"店{i}", "定位标签": "占位，待运营提供", "分配记录数": 9} for i in range(1, 7)]


def test_bind_demo_shop_toggle_and_update_position():
    state = init_shop_state(_sample_slots())
    assert len(state) == 6
    assert state["店1"]["position"] == "定位占位"
    assert state["店1"]["enabled"] is True

    # 演示绑定新店铺（支持 SHEIN / Temu / 亚马逊 / 速卖通）
    assert set(PLATFORMS) == {"SHEIN", "Temu", "亚马逊", "速卖通"}
    state, new_id = bind_demo_shop(state, platform="Temu", name="北美节日店", position="节日派对")
    assert new_id == "店7"
    assert state["店7"]["is_demo_bound"] is True
    assert state["店7"]["connection_status"] == "演示绑定"
    assert state["店7"]["platform"] == "Temu"

    # 停用与修改定位标签
    state = toggle_shop_enabled(state, "店2")
    state = update_shop_position(state, "店1", "万圣爆款")
    cards = {c["id"]: c for c in merged_shop_cards(state, _sample_slots())}
    assert cards["店1"]["position"] == "万圣爆款"
    assert cards["店1"]["allocated"] == 9
    assert cards["店2"]["enabled"] is False
    assert cards["店2"]["status_label"] == "已停用"
    assert cards["店7"]["allocated"] == 0
    assert cards["店7"]["status_label"] == "演示绑定"


def test_bind_rejects_unsupported_platform():
    with pytest.raises(ValueError, match="不支持的平台"):
        bind_demo_shop({}, platform="UnknownPlatform")
