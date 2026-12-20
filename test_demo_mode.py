"""公开演示模式的数据库边界只读且不触碰模型。"""
import sqlite3

import pytest

from demo_mode import is_demo_readonly, open_app_db


def test_demo_switch_only_enables_on_one():
    assert is_demo_readonly({"DEMO_READONLY": "1"})
    assert not is_demo_readonly({})
    assert not is_demo_readonly({"DEMO_READONLY": "0"})


def test_demo_database_can_read_but_cannot_write(tmp_path):
    path = tmp_path / "products.db"
    with open_app_db(path) as db:
        db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
                   "VALUES ('P1','日常','气球','150x210cm','涤纶',1000,'x.jpg','pending')")
    before = path.read_bytes()
    with open_app_db(path, readonly=True) as db:
        assert db.execute("SELECT COUNT(*) FROM products").fetchone()[0] == 1
        assert db.execute("PRAGMA query_only").fetchone()[0] == 1
        with pytest.raises(sqlite3.OperationalError):
            db.execute("UPDATE products SET status='approved' WHERE id='P1'")
    assert path.read_bytes() == before


def test_demo_does_not_create_missing_database(tmp_path):
    path = tmp_path / "missing.db"
    with pytest.raises(sqlite3.OperationalError):
        open_app_db(path, readonly=True)
    assert not path.exists()
