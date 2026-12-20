"""工作台扩展页的只读查询；表不存在时给空状态。"""
from pathlib import Path
from collections import Counter


def current_run_compliance(items):
    """仅统计 results.json 本轮逐款最终处置，历史合规记录不计入。"""
    ids = [item["id"] for item in items]
    if len(ids) != len(set(ids)):
        raise ValueError("本轮结果存在重复商品编号，不能统计合规处置")
    counts = Counter((item["stage"], item["decision"]) for item in items
                     if item["decision"] in ("block", "hold"))
    rows = [{"检查层": stage, "处置": decision, "商品数": count}
            for (stage, decision), count in sorted(counts.items())]
    return rows, sum(item["decision"] == "block" for item in items), \
        sum(item["decision"] == "hold" for item in items)


def table_exists(db, name):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None


def task_rows(db):
    if not table_exists(db, "tasks"):
        return []
    columns = {row[1] for row in db.execute("PRAGMA table_info(tasks)")}
    summary_only = "AND t.node_name IS NULL " if "node_name" in columns else ""
    return [dict(zip(("编号", "主题", "当前阶段", "风险", "创建时间"), row)) for row in db.execute(
        "SELECT t.product_id,p.theme,t.current_stage,t.risk_level,t.created_at "
        "FROM tasks t JOIN products p ON p.id=t.product_id "
        "WHERE t.id=(SELECT MAX(id) FROM tasks WHERE product_id=t.product_id " +
        ("AND node_name IS NULL" if "node_name" in columns else "") + ") " + summary_only +
        "ORDER BY t.created_at DESC,t.product_id")]


def compliance_rows(db):
    if not table_exists(db, "compliance_records"):
        return [], []
    counts = [dict(zip(("检查层", "处置", "数量"), row)) for row in db.execute(
        "SELECT check_layer,disposition,COUNT(*) FROM compliance_records "
        "WHERE disposition IN ('block','hold') GROUP BY check_layer,disposition "
        "ORDER BY COUNT(*) DESC,check_layer")]
    citations = [dict(zip(("编号", "检查层", "理由与判例", "时间"), row)) for row in db.execute(
        "SELECT product_id,check_layer,matched_rule,created_at FROM compliance_records "
        "WHERE matched_rule LIKE '%参考%' ORDER BY id DESC LIMIT 30")]
    return counts, citations


def store_rows(db):
    if not table_exists(db, "store_assignments"):
        return []
    return [dict(zip(("店铺", "已分配商品数", "最近分配"), row)) for row in db.execute(
        "SELECT store_id,COUNT(*),MAX(created_at) FROM store_assignments "
        "GROUP BY store_id ORDER BY store_id")]


STORE_SLOTS = tuple(f"店{i}" for i in range(1, 7))


def store_slots(db):
    """六店只是位置占位；商品数严格来自实际分配表。"""
    actual = {row["店铺"]: row["已分配商品数"] for row in store_rows(db)}
    return [{"店铺": slot, "定位标签": "占位，待运营提供", "分配记录数": actual.get(slot, 0)}
            for slot in STORE_SLOTS]


def store_assignment_rows(db):
    if not table_exists(db, "store_assignments"):
        return []
    columns = {row[1] for row in db.execute("PRAGMA table_info(store_assignments)")}
    status = "status" if "status" in columns else "'pass'"
    reason = "reason" if "reason" in columns else "''"
    return [dict(zip(("店铺", "商品编号", "标题", "价格（分）", "状态", "原因", "分配时间"), row)) for row in db.execute(
        f"SELECT store_id,product_id,title,price_cents,{status},{reason},created_at FROM store_assignments "
        "ORDER BY store_id,product_id")]


def monitor_rows(db):
    if not table_exists(db, "agent_runs"):
        return []
    latest = (db.execute("SELECT run_id,run_type FROM runs ORDER BY created_at DESC,run_id DESC LIMIT 1").fetchone()
              if table_exists(db, "runs") else None)
    if not latest:
        latest = db.execute("SELECT run_id,run_type FROM agent_runs ORDER BY id DESC LIMIT 1").fetchone()
    if not latest:
        return []
    return [dict(zip(("商品编号", "节点", "Agent", "处置", "耗时毫秒", "开始时间", "结束时间", "模型", "运行类型"), row))
            for row in db.execute(
                "SELECT COALESCE(product_id,'候选池'),node,agent_name,decision,duration_ms,"
                "started_at,ended_at,model_name,run_type "
                "FROM agent_runs WHERE run_id=? ORDER BY product_id,id", (latest[0],))]


def monitor_run_meta(db):
    if table_exists(db, "runs"):
        row = db.execute("SELECT run_id,run_type,status FROM runs ORDER BY created_at DESC,run_id DESC LIMIT 1").fetchone()
        if row:
            return {"run_id": row[0], "run_type": row[1], "status": row[2]}
    return None


def monitor_summary(db):
    if not table_exists(db, "agent_runs"):
        return []
    latest = (db.execute("SELECT run_id FROM runs ORDER BY created_at DESC,run_id DESC LIMIT 1").fetchone()
              if table_exists(db, "runs") else None)
    if not latest:
        latest = db.execute("SELECT run_id FROM agent_runs ORDER BY id DESC LIMIT 1").fetchone()
    if not latest:
        return []
    return [dict(zip(("Agent", "调用次数", "平均耗时毫秒", "pass", "block", "hold", "skip"), row))
            for row in db.execute(
                "SELECT agent_name,SUM(CASE WHEN decision!='skip' THEN 1 ELSE 0 END),"
                "ROUND(AVG(CASE WHEN decision!='skip' THEN duration_ms END),1),"
                "SUM(CASE WHEN decision='pass' THEN 1 ELSE 0 END),"
                "SUM(CASE WHEN decision='block' THEN 1 ELSE 0 END),"
                "SUM(CASE WHEN decision='hold' THEN 1 ELSE 0 END),"
                "SUM(CASE WHEN decision='skip' THEN 1 ELSE 0 END) "
                "FROM agent_runs WHERE run_id=? AND agent_name!='终点' "
                "GROUP BY agent_name ORDER BY agent_name", (latest[0],))]


def approval_history(db):
    if not table_exists(db, "approvals"):
        return []
    return [dict(zip(("编号", "审批人", "决定", "理由", "时间"), row)) for row in db.execute(
        "SELECT product_id,approver,result,reason,created_at FROM approvals ORDER BY id DESC LIMIT 100")]


def evaluation_history(output_dir):
    history = Path(output_dir) / "history"
    if not history.exists():
        return []
    return [{"文件": path.name, "大小字节": path.stat().st_size,
             "修改时间": path.stat().st_mtime} for path in sorted(history.iterdir(), reverse=True)
            if path.is_file()]
