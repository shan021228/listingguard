"""单元测试统一禁止真实网络连接，防止误调模型或下载 embedding。"""
import socket

import pytest


@pytest.fixture(autouse=True)
def forbid_external_network(monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("单元测试禁止真实网络连接；请注入假模型或假检索")
    monkeypatch.setattr(socket.socket, "connect", blocked)
    monkeypatch.setattr(socket, "create_connection", blocked)
