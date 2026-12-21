"""FastAPI 后端离线接口测试：直接调用路由函数，零网络连接、兼容 conftest.py。"""
from fastapi import HTTPException
import pytest

import api_server


def test_core_readonly_endpoints(monkeypatch):
    monkeypatch.setenv("DEMO_READONLY", "1")
    assert api_server.health() == {"ok": True, "readonly": True}

    b = api_server.bootstrap()
    assert b["counts"] == {"exported": 18, "blocked": 24, "held": 8}
    assert b["correct_count"] == 50
    assert len(b["products"]) == 50
    assert len(b["shops"]["cards"]) == 6
    assert b["shops"]["cards"][0]["position"] == "节日主题店"
    assert b["shops"]["cards"][0]["connection_status"] == "已连接"

    assert len(api_server.list_products()["items"]) == 50
    assert api_server.get_product("E01")["id"] == "E01"
    assert api_server.list_tasks()["total"] == 50
    assert api_server.get_compliance()["blocked"] == 24
    assert len(api_server.get_shops()["cards"]) == 6
    assert "summary" in api_server.get_monitor()
    assert api_server.get_evaluation()["correct_count"] == 50
    assert "evaluations" in api_server.get_history()
    assert api_server.get_settings()["mode"] == "只读演示"


def test_approval_endpoint_enforces_blocked_redline_and_readonly_session(monkeypatch):
    monkeypatch.setenv("DEMO_READONLY", "1")
    # 高风险拦截款不可通过审批接口放行
    with pytest.raises(HTTPException) as exc:
        api_server.decide_approval(api_server.ApprovalRequest(product_id="E02", result="通过"))
    assert exc.value.status_code == 400

    # 待人工款只返回会话记录，不写库
    res = api_server.decide_approval(api_server.ApprovalRequest(product_id="E03", result="通过"))
    assert res["persisted"] is False
    assert res["mode"] == "session"


def test_intake_chat_and_image_security(monkeypatch):
    monkeypatch.setenv("DEMO_READONLY", "1")
    res = api_server.intake_chat(api_server.ChatRequest(text="适合新年的背景布，30元以内"))
    reply = res["reply"]
    assert reply["candidates"]
    assert all(c["theme"] == "新年" and c["price_yuan"] <= 30 for c in reply["candidates"])

    img = api_server.get_image("E01_南瓜蜘蛛网.jpg")
    assert img.path.name == "E01_南瓜蜘蛛网.jpg"
    with pytest.raises(HTTPException) as exc:
        api_server.get_image("../api_server.py")
    assert exc.value.status_code == 400
