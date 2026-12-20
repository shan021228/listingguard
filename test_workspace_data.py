from gates import init_db
from graph_pipeline import ensure_run_tables
from workspace_data import (task_rows, compliance_rows, current_run_compliance,
                            store_rows, store_slots, store_assignment_rows,
                            monitor_rows, monitor_summary,
                            approval_history, evaluation_history)


def test_empty_workspace_pages_show_no_fabricated_rows(tmp_path):
    db = init_db(":memory:")
    assert task_rows(db) == []
    assert compliance_rows(db) == ([], [])
    assert store_rows(db) == []
    assert len(store_slots(db)) == 6
    assert all(row["分配记录数"] == 0 for row in store_slots(db))
    assert store_assignment_rows(db) == []
    assert monitor_rows(db) == []
    assert monitor_summary(db) == []
    assert approval_history(db) == []
    assert evaluation_history(tmp_path) == []


def test_workspace_reads_real_task_and_compliance_records():
    db = init_db(":memory:")
    db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
               "VALUES ('P1','日常','绿叶','150x210cm','涤纶',1000,'x.jpg','blocked')")
    db.execute("INSERT INTO tasks(product_id,current_stage,risk_level) VALUES ('P1','done:block:vision','high')")
    db.execute("INSERT INTO compliance_records(product_id,check_layer,matched_rule,disposition,rule_version) "
               "VALUES ('P1','vision','参考[合规判例.md/品牌水印]','block','v1')")
    assert task_rows(db)[0]["当前阶段"] == "done:block:vision"
    counts, citations = compliance_rows(db)
    assert counts[0]["数量"] == 1
    assert citations[0]["编号"] == "P1"


def test_current_run_compliance_counts_products_once_not_historical_records():
    items = [{"id": "P1", "stage": "vision", "decision": "block"},
             {"id": "P2", "stage": "size_unit", "decision": "hold"},
             {"id": "P3", "stage": "export", "decision": "pass"}]
    rows, blocked, held = current_run_compliance(items)
    assert (blocked, held) == (1, 1)
    assert sum(row["商品数"] for row in rows) == 2


def test_current_run_compliance_rejects_duplicate_product():
    import pytest
    with pytest.raises(ValueError, match="重复商品编号"):
        current_run_compliance([{"id": "P1", "stage": "vision", "decision": "block"}] * 2)


def test_monitor_reads_real_agent_runs_and_latest_batch():
    db = init_db(":memory:")
    ensure_run_tables(db)
    db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
               "VALUES ('P1','日常','绿叶','150x210cm','涤纶',1000,'x.jpg','approved')")
    for batch, decision in (("old", "block"), ("new", "pass"), ("new", "hold")):
        db.execute("INSERT INTO agent_runs(product_id,node,started_at,ended_at,duration_ms,decision,model_name,run_id,run_type,agent_name) "
                   "VALUES ('P1','vision','2026-01-01','2026-01-01',10,?,?,?,'mock','合规 Agent')",
                   (decision, "fake-vision", batch))
    db.commit()
    rows = monitor_rows(db)
    assert len(rows) == 2
    assert {row["处置"] for row in rows} == {"pass", "hold"}
    summary = monitor_summary(db)
    assert summary[0]["调用次数"] == 2
    assert (summary[0]["pass"], summary[0]["block"], summary[0]["hold"]) == (1, 0, 1)


def test_store_page_reads_six_real_assignments_and_status():
    from store_agent import ensure_store_table
    db = init_db(":memory:")
    db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
               "VALUES ('P1','日常','绿叶','150x210cm','涤纶',1000,'x.jpg','approved')")
    ensure_store_table(db)
    for number in range(1, 7):
        db.execute("INSERT INTO store_assignments"
                   "(product_id,store_id,title,bullets_json,price_cents,status,reason,image_order_json) "
                   "VALUES (?,?,?,?,?,?,?,?)",
                   ("P1", f"店{number}", f"标题{number}", "[]", 2000 + number, "pass", "", "[]"))
    db.commit()
    assert [row["分配记录数"] for row in store_slots(db)] == [1] * 6
    details = store_assignment_rows(db)
    assert len(details) == 6
    assert {row["标题"] for row in details} == {f"标题{i}" for i in range(1, 7)}
    assert all(row["状态"] == "pass" for row in details)
