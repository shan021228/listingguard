from decimal import Decimal
import pytest

from gates import init_db, price_floor
import store_agent
from store_agent import assign_stores, assign_exported


def _setup():
    db = init_db(":memory:")
    db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
               "VALUES ('P1','日常','气球','150x210cm','涤纶',2000,'x.jpg','approved')")
    package = {"id": "P1", "title": "气球背景布 150x210cm 涤纶", "bullets": [
        "150x210cm适合摄影", "涤纶材质", "气球图案"], "activity_price": "25.00",
        "images": [f"image{i}.jpg" for i in range(6)]}
    package["activity_price"] = "28.00"
    return db, package


def test_store_titles_are_unique_and_bullets_rotated():
    db, package = _setup()
    rows = assign_stores(db, "P1", package, ["店A", "店B", "店C"], pricing_category="婚礼花墙")
    assert len({row["title"] for row in rows}) == 3
    assert len({tuple(row["bullets"]) for row in rows}) == 3


def test_store_price_gradient_respects_floor():
    db, package = _setup()
    rows = assign_stores(db, "P1", package, ["店A", "店B", "店C"], pricing_category="婚礼花墙")
    assert [row["price_cents"] for row in rows] == [2660, 2716, 2772]
    assert all(price_floor(Decimal(row["price_cents"]) / 100, 20, Decimal("0.1")).decision == "pass"
               for row in rows)


def test_store_assignments_are_complete_and_duplicates_idempotent():
    db, package = _setup()
    first = assign_stores(db, "P1", package, ["店A", "店B", "店C"], pricing_category="婚礼花墙")
    repeated = assign_stores(db, "P1", package, ["店A", "店B", "店C"], pricing_category="婚礼花墙")
    assert repeated == first
    assert len(first) == 3
    assert db.execute("SELECT COUNT(*) FROM store_assignments WHERE product_id='P1'").fetchone()[0] == 3
    assert db.execute("SELECT COUNT(DISTINCT store_id) FROM store_assignments").fetchone()[0] == 3


def test_store_gradient_cannot_exceed_placeholder_band():
    db, package = _setup()
    package["activity_price"] = "42.00"
    rows = assign_stores(db, "P1", package, ["店A", "店B"], pricing_category="婚礼花墙")
    assert [row["status"] for row in rows] == ["pass", "hold"]
    assert "占位竞品价带" in rows[1]["reason"]


def test_single_store_keeps_original_title():
    db, package = _setup()
    assigned = assign_stores(db, "P1", package, ["店A"])
    assert assigned[0]["title"] == package["title"]


def test_six_stores_unique_titles_prices_and_image_order():
    db, package = _setup()
    rows = assign_stores(db, "P1", package, [f"店{i}" for i in range(1, 7)],
                         pricing_category="婚礼花墙")
    assert len({row["title"] for row in rows}) == 6
    assert len({tuple(row["bullets"]) for row in rows}) == 6
    assert len({row["price_cents"] for row in rows}) == 6
    assert len({tuple(row["image_order"]) for row in rows}) == 6
    assert all(row["status"] == "pass" for row in rows)
    assert all(2660 <= row["price_cents"] <= 2940 for row in rows)


def test_invalid_variant_holds_only_its_store(monkeypatch):
    db, package = _setup()
    original = store_agent.forbidden_words
    from gates import Result
    def one_bad(text, terms):
        return Result("block", "forbidden_term") if "摄影布景" in text else original(text, terms)
    monkeypatch.setattr(store_agent, "forbidden_words", one_bad)
    rows = assign_stores(db, "P1", package, ["店1", "店2"], pricing_category="婚礼花墙")
    assert [row["status"] for row in rows] == ["hold", "pass"]


def test_price_below_floor_auto_adjusts_and_records():
    db, package = _setup()
    package["activity_price"] = "21.00"
    row = assign_stores(db, "P1", package, ["店1"])[0]
    assert row["price_cents"] == 2200
    assert "上调至成本安全下限" in row["reason"]


def test_five_percent_limit_uses_cent_rounding():
    db, package = _setup()
    db.execute("UPDATE products SET cost_cents=1100 WHERE id='P1'")
    package["activity_price"] = "12.10"
    rows = assign_stores(db, "P1", package, [f"店{i}" for i in range(1, 7)])
    assert rows[-1]["price_cents"] == 1271
    assert rows[-1]["status"] == "pass"  # +5% 分币舍入不构成超限


def test_store_added_later_keeps_distinct_title():
    db, package = _setup()
    first = assign_stores(db, "P1", package, ["店1"])[0]
    second = assign_stores(db, "P1", package, ["店2"], pricing_category="婚礼花墙")[0]
    assert first["title"] != second["title"]
    assert second["price_cents"] != first["price_cents"]


def test_one_image_order_is_zero_and_six_store_bulk_rerun_is_idempotent(tmp_path):
    import json
    db_path = tmp_path / "products.db"
    db, package = _setup()
    with init_db(db_path) as file_db:
        file_db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
                        "VALUES ('P1','日常','气球','150x210cm','涤纶',2000,'x.jpg','approved')")
    package.pop("images")
    package["image_path"] = "x.jpg"
    results = tmp_path / "results.json"
    results.write_text(json.dumps({"items": [{"id": "P1", "decision": "pass", "stage": "export"}]}), encoding="utf-8")
    packages = tmp_path / "packages"
    packages.mkdir()
    (packages / "P1.json").write_text(json.dumps(package, ensure_ascii=False), encoding="utf-8")
    first, errors = assign_exported(db_path, results, packages)
    second, repeated_errors = assign_exported(db_path, results, packages)
    assert not errors and not repeated_errors
    assert first == second
    assert len(first["P1"]) == 6
    assert all(row["image_order"] == [0] for row in first["P1"])
    with init_db(db_path) as file_db:
        assert file_db.execute("SELECT COUNT(*) FROM store_assignments").fetchone()[0] == 6
