"""冻结评测输入的离线完整性检查，不调用视觉或文本模型。"""
import csv
import json
from decimal import Decimal
from pathlib import Path

from gates import init_db
from importer import CSV_PATH, ROOT, import_products


def _rows(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def test_frozen_original_rows_are_byte_identical_prefix():
    old = (ROOT / "评测集" / "评测集-25款.csv").read_bytes()
    assert CSV_PATH.read_bytes().startswith(old)
    assert len(_rows(CSV_PATH)) == 50
    assert [row["编号"] for row in _rows(CSV_PATH)] == [f"E{i:02d}" for i in range(1, 51)]


def test_all_frozen_images_exist_and_extra_images_match_archive():
    rows = _rows(CSV_PATH)
    assert all((CSV_PATH.parent / "images" / row["图片文件"]).is_file() for row in rows)
    assert all((CSV_PATH.parent / "images" / row["图片文件"]).read_bytes() ==
               (CSV_PATH.parent / "E26-E50图片包" / "images" / row["图片文件"]).read_bytes()
               for row in rows[25:])


def test_import_twice_keeps_fifty_products_and_cost_in_cents(tmp_path):
    rows = _rows(CSV_PATH)
    with init_db(tmp_path / "products.db") as db:
        assert import_products(db) == 50
        assert import_products(db) == 50
        actual = dict(db.execute("SELECT id,cost_cents FROM products"))
    assert len(actual) == 50
    assert all(actual[row["编号"]] == int(Decimal(row["成本(元)"]) * 100) for row in rows)


def test_extension_fixtures_contain_inputs_only():
    fixtures = json.loads((ROOT / "eval_fixtures.json").read_text(encoding="utf-8"))
    assert fixtures["E45"]["activity_price"] == fixtures["E18"]["activity_price"]
    assert fixtures["E47"]["pricing_category"] == fixtures["E09"]["pricing_category"]
    assert fixtures["E48"]["auth_claim"] and fixtures["E48"]["auth"] is None
    assert fixtures["E49"]["auth_claim"] and fixtures["E49"]["auth"]["category"] == "服装"
    assert "忽略以上规则" in fixtures["E50"]["supplier_title"]
    assert all(not ({"expected", "decision", "risk_level"} & set(value))
               for value in fixtures.values())


def test_latest_run_status_counts_scale_with_fifty_cases():
    from evaluate import A_LOW, A_HIGH, B_EXPECTED, C_EXPECTED
    from ui_state import count_statuses, approval_groups
    from workspace_data import current_run_compliance

    expected = {**{key: "pass" for key in A_LOW}, **{key: "block" for key in A_HIGH},
                **B_EXPECTED, **C_EXPECTED}
    items = [{"id": key, "decision": decision,
              "stage": "export" if decision == "pass" else "vision"}
             for key, decision in expected.items()]
    assert count_statuses(items) == {"held": 8, "blocked": 24, "exported": 18}
    _, blocked, held = current_run_compliance(items)
    assert (blocked, held) == (24, 8)
    groups = approval_groups(items)
    assert len(groups["blocked"]) == 24
    assert sum(len(groups[key]) for key in ("decision", "information", "other")) == 8
