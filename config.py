"""从项目根目录 .env 装载本地配置；现有进程环境变量优先。"""
import os
from pathlib import Path
import re


ENV_FILE = Path(__file__).resolve().parent / ".env"
ALLOWED_KEYS = frozenset(("LLM_BASE_URL", "LLM_API_KEY", "LLM_VISION_MODEL",
                          "LLM_TEXT_MODEL", "EMBEDDING_MODEL", "RAG_ENABLED"))


def load_local_env(path=ENV_FILE, environ=None):
    """只解析简单 KEY=VALUE；不执行文件内容，不覆盖已有非空环境变量。"""
    target = os.environ if environ is None else environ
    path = Path(path)
    if not path.is_file():
        return ()
    loaded = []
    for number, raw in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        name, separator, value = line.partition("=")
        name = name.strip()
        if not separator or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
            raise ValueError(f".env 第 {number} 行格式错误，应为 KEY=VALUE")
        if name not in ALLOWED_KEYS:
            raise ValueError(f".env 第 {number} 行含未知变量 {name}")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if value and not target.get(name):
            target[name] = value
            loaded.append(name)
    return tuple(loaded)


# 模块首次导入时读取一次，使测试里的环境变量删除操作仍可稳定验证缺项保护。
load_local_env()
