"""人工审批只留决定记录，不改变商品数据或触发流水线。"""

REQUIRED_COLUMNS = {"product_id", "approver", "result", "reason", "created_at"}

def missing_approval_columns(db):
    present = {row[1] for row in db.execute("PRAGMA table_info(approvals)")}
    return sorted(REQUIRED_COLUMNS - present)

def submit_approval(db, product_id, approver, result, reason):
    missing = missing_approval_columns(db)
    if missing:
        raise RuntimeError("审批表缺少字段：" + ", ".join(missing) +
                           "；需先制定数据迁移并备份原表，本函数不自动改 schema")
    if result not in ("通过", "驳回"):
        raise ValueError("审批结果无效")
    if not approver.strip() or not reason.strip():
        raise ValueError("审批人和理由不能为空")
    row = db.execute("SELECT status FROM products WHERE id=?", (product_id,)).fetchone()
    if row is None or row[0] != "held":
        return False
    # 决策类和信息缺失类均只落审批记录；不得假装已重新预检或导出。
    with db:
        db.execute("INSERT INTO approvals(product_id,approver,result,reason) VALUES (?,?,?,?)",
                   (product_id, approver.strip(), result, reason.strip()))
    return True

