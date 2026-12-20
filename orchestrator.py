"""LangGraph 批量主控：并发隔离、节点快照与可恢复处理。"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import csv
import json
from pathlib import Path
import sqlite3
from time import perf_counter
from uuid import uuid4
import argparse

from importer import CSV_PATH, ROOT, import_products
from gates import init_db
from graph_pipeline import process_graph, ensure_run_tables, STEPS
from evaluation_guard import require_llm_env

STAGES = STEPS
DEFAULT_DB = ROOT / "output" / "products.db"


def _connect(path):
    db = sqlite3.connect(path, timeout=30)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA busy_timeout=30000")
    return db


def _set_stage(db, task_id, stage, risk="medium"):
    if stage not in STAGES and not stage.startswith(("done:", "failed:")):
        raise ValueError(f"未知流水线阶段：{stage}")
    with db:
        db.execute("UPDATE tasks SET current_stage=?,risk_level=? WHERE id=?",
                   (stage, risk, task_id))


def _previous_result(product_id):
    for folder in ("packages", "blocked"):
        path = ROOT / "output" / folder / f"{product_id}.json"
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            return {"id": product_id, "decision": data.get("decision", "pass"),
                    "stage": data.get("stage", "export"),
                    "risk_level": data.get("risk_level", "low" if folder == "packages" else "medium"),
                    "reason": data.get("reason", ""), "resumed": True}
    return None


def run_batch(product_ids=None, *, db_path=DEFAULT_DB, fixtures_path=None,
              concurrency=4, resume=True, processor=process_graph,
              run_id=None, run_type="manual"):
    """中断后重跑未完成款；已完成款直接读取现有产物。"""
    if run_type not in ("mock", "eval", "manual"):
        raise ValueError("run_type 必须为 mock/eval/manual")
    # 真正调用模型前先验配置，避免缺变量时批量写入无效的 hold 结果。
    if processor is process_graph and run_type != "mock":
        require_llm_env()
    if not isinstance(concurrency, int) or concurrency < 1:
        raise ValueError("并发数必须为正整数")
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    fixtures_path = Path(fixtures_path or ROOT / "eval_fixtures.json")
    fixtures = json.loads(fixtures_path.read_text(encoding="utf-8-sig")) if fixtures_path.exists() else {}
    rows = {row["编号"]: row for row in csv.DictReader(CSV_PATH.open(encoding="utf-8-sig", newline=""))}
    wanted = sorted(product_ids or rows)
    with init_db(db_path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA busy_timeout=30000")
        ensure_run_tables(db)
        if run_id is None and resume:
            unfinished = db.execute("SELECT run_id FROM runs WHERE run_type=? AND status='running' "
                                    "ORDER BY created_at DESC LIMIT 1", (run_type,)).fetchone()
            run_id = unfinished[0] if unfinished else None
        run_id = run_id or uuid4().hex
        existing_run = db.execute("SELECT run_type FROM runs WHERE run_id=?", (run_id,)).fetchone()
        if existing_run and existing_run[0] != run_type:
            raise ValueError("同一 run_id 的 run_type 不可改变")
        with db:
            db.execute("INSERT OR IGNORE INTO runs(run_id,run_type,status,created_at) VALUES (?,?,?,?)",
                       (run_id, run_type, "running", datetime.now().astimezone().isoformat()))
            db.execute("UPDATE runs SET status='running' WHERE run_id=?", (run_id,))
        # 每轮同步 CSV；UPSERT 保证已有商品不重复，新扩样商品能进入旧数据库。
        import_products(db)
        tasks = {}
        completed = {}
        for product_id in wanted:
            if product_id not in rows:
                raise ValueError(f"候选商品未在 CSV 中：{product_id}")
            existing = db.execute("SELECT id,current_stage,state_json FROM tasks "
                                  "WHERE run_id=? AND product_id=? AND node_name IS NULL "
                                  "ORDER BY id DESC LIMIT 1", (run_id, product_id)).fetchone()
            if resume and existing and existing[1].startswith("done:") and existing[2]:
                completed[product_id] = {**json.loads(existing[2]), "resumed": True}
                continue
            if existing:
                task_id = existing[0]
                _set_stage(db, task_id, "import")
            else:
                with db:
                    task_id = db.execute("INSERT INTO tasks(product_id,current_stage,risk_level,run_id,run_type) "
                                         "VALUES (?,?,?,?,?)", (product_id, "import", "medium",
                                               run_id, run_type)).lastrowid
            if not resume:
                with db:
                    db.execute("DELETE FROM tasks WHERE run_id=? AND product_id=? AND node_name IS NOT NULL",
                               (run_id, product_id))
            tasks[product_id] = task_id

    def work(product_id, task_id):
        with _connect(db_path) as db:
            def mark(stage):
                _set_stage(db, task_id, stage)
            try:
                result = processor(db, product_id,
                                   submit_date=rows[product_id]["提交日期"],
                                   stage_callback=mark, run_id=run_id, run_type=run_type,
                                   **fixtures.get(product_id, {}))
                _set_stage(db, task_id,
                           f"done:{result['decision']}:{result['stage']}", result["risk_level"])
                with db:
                    db.execute("UPDATE tasks SET state_json=? WHERE id=?",
                               (json.dumps(result, ensure_ascii=False), task_id))
                return result
            except Exception as exc:
                failure = {"id": product_id, "decision": "hold", "stage": "orchestrator",
                           "risk_level": "medium", "reason": f"{type(exc).__name__}: {exc}"}
                _set_stage(db, task_id, "failed:" + type(exc).__name__)
                with db:
                    db.execute("UPDATE tasks SET state_json=? WHERE id=?",
                               (json.dumps(failure, ensure_ascii=False), task_id))
                return failure

    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        pending = {executor.submit(work, product_id, task_id): product_id
                   for product_id, task_id in tasks.items()}
        for future in as_completed(pending):
            product_id = pending[future]
            try:
                completed[product_id] = future.result()
            except Exception as exc:
                completed[product_id] = {"id": product_id, "decision": "hold",
                                         "stage": "orchestrator", "risk_level": "medium",
                                         "reason": f"{type(exc).__name__}: {exc}"}
    with _connect(db_path) as db:
        with db:
            db.execute("UPDATE runs SET status='completed' WHERE run_id=?", (run_id,))
    return {product_id: completed[product_id] for product_id in wanted}


def main():
    parser = argparse.ArgumentParser(description="LangGraph 批量主控；未配置模型时启动前退出")
    parser.add_argument("--db", default=str(DEFAULT_DB))
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--run-id", default=None, help="指定已有批次以恢复未完成节点")
    parser.add_argument("--products", nargs="*", help="仅运行指定商品；省略则处理 CSV 全部商品")
    args = parser.parse_args()
    result = run_batch(args.products, db_path=args.db, concurrency=args.concurrency,
                       run_id=args.run_id, run_type="manual")
    counts = {decision: sum(item["decision"] == decision for item in result.values())
              for decision in ("pass", "hold", "block")}
    print(f"完成 {len(result)} 款：{counts}；商品顺序：{', '.join(result)}")


if __name__ == "__main__":
    main()
