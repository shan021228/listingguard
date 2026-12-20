from gates import init_db
from approval_service import submit_approval


def test_hold_approval_records_decision_without_changing_status():
    db = init_db(":memory:")
    db.execute("INSERT INTO products(id,theme,style,cost_cents,image_path,status) "
               "VALUES ('T1','日常','测试',100,'x.jpg','held')")
    assert submit_approval(db, "T1", "审核员", "通过", "已补齐资料")
    assert db.execute("SELECT status FROM products WHERE id='T1'").fetchone()[0] == "held"
    assert db.execute("SELECT approver,result,reason FROM approvals WHERE product_id='T1'").fetchone() == (
        "审核员", "通过", "已补齐资料")


def test_block_cannot_be_approved():
    db = init_db(":memory:")
    db.execute("INSERT INTO products(id,theme,style,cost_cents,image_path,status) "
               "VALUES ('T2','日常','测试',100,'x.jpg','blocked')")
    assert not submit_approval(db, "T2", "审核员", "通过", "尝试放行")
    assert db.execute("SELECT COUNT(*) FROM approvals").fetchone()[0] == 0

