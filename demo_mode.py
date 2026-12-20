"""公开演示版的只读数据库边界，不导入模型或本地密钥配置。"""
import os
from pathlib import Path
import sqlite3


def is_demo_readonly(environ=None):
    values = os.environ if environ is None else environ
    return values.get("DEMO_READONLY") == "1"


def open_app_db(path, *, readonly=False):
    path = Path(path).resolve()
    if readonly:
        # mode=ro 防止创建数据库；query_only 再阻止当前连接执行写语句。
        db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
        db.execute("PRAGMA query_only=ON")
    else:
        from gates import init_db
        path.parent.mkdir(parents=True, exist_ok=True)
        db = init_db(path)
    db.row_factory = sqlite3.Row
    return db
