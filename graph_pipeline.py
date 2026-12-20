"""LangGraph 单款编排；每个已完成节点持久化并可跳过重放。"""
from datetime import datetime, timezone
from decimal import Decimal
from typing import TypedDict
from time import perf_counter
import json
import os
import tempfile

from langgraph.graph import StateGraph, START, END

import compliance
import copywriter
from authorization import authorization_check
from category_agent import fill_attributes
from gates import run_gates, size_check
from injection import sanitize_supplier_text
from pipeline import ROOT, OUT, _record, _stop
from pricing import pricing_check
from season import season_check
from sku_agent import build_skus


class ProductState(TypedDict, total=False):
    product: dict
    result: dict
    vision: dict
    category: dict
    skus: list
    written: dict
    price: str
    approval_pending: bool
    node_outcome: str


STEPS = ("import", "preflight", "season", "supplier_injection", "vision", "authorization",
         "pricing", "category_attributes", "sku_matrix", "copywriter", "postflight", "export")
RUN_TYPES = ("mock", "eval", "manual")
NODE_AGENT = {"import": "主控", "preflight": "主控", "season": "主控",
              "supplier_injection": "主控", "vision": "合规 Agent",
              "authorization": "合规 Agent", "pricing": "定价 Agent",
              "category_attributes": "类目 Agent", "sku_matrix": "SKU Agent",
              "copywriter": "文案 Agent", "postflight": "主控", "export": "终点"}


def ensure_run_tables(db):
    """节点快照以 run_id+商品+节点唯一；旧表保留但不再作为续跑依据。"""
    with db:
        task_columns = {row[1] for row in db.execute("PRAGMA table_info(tasks)")}
        for name, definition in (("node_name", "TEXT"), ("state_json", "TEXT"),
                                 ("node_decision", "TEXT"), ("run_id", "TEXT"),
                                 ("run_type", "TEXT")):
            if name not in task_columns:
                db.execute(f"ALTER TABLE tasks ADD COLUMN {name} {definition}")
        db.execute("DROP INDEX IF EXISTS idx_tasks_product_node")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_run_product_node "
                   "ON tasks(run_id,product_id,node_name)")
        db.execute("CREATE TABLE IF NOT EXISTS runs("
                   "run_id TEXT PRIMARY KEY,run_type TEXT NOT NULL,"
                   "status TEXT NOT NULL,created_at TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS agent_runs("
                   "id INTEGER PRIMARY KEY,product_id TEXT,"
                   "node TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT NOT NULL,"
                   "duration_ms INTEGER NOT NULL,decision TEXT NOT NULL,model_name TEXT NOT NULL,"
                   "run_id TEXT NOT NULL DEFAULT 'legacy',run_type TEXT NOT NULL DEFAULT 'manual',"
                   "agent_name TEXT NOT NULL DEFAULT '主控')")
        columns = {row[1] for row in db.execute("PRAGMA table_info(agent_runs)")}
        for name, definition in (("run_id", "TEXT NOT NULL DEFAULT 'legacy'"),
                                 ("run_type", "TEXT NOT NULL DEFAULT 'manual'"),
                                 ("agent_name", "TEXT NOT NULL DEFAULT '主控'")):
            if name not in columns:
                db.execute(f"ALTER TABLE agent_runs ADD COLUMN {name} {definition}")


def node_model(name):
    if name == "vision":
        return os.getenv("LLM_VISION_MODEL") or "未配置"
    if name == "copywriter":
        return os.getenv("LLM_TEXT_MODEL") or "未配置"
    if name == "category_attributes" and os.getenv("RAG_ENABLED", "true").lower() not in ("0", "false", "off"):
        return os.getenv("EMBEDDING_MODEL") or "BAAI/bge-small-zh-v1.5"
    return "code"


def atomic_package(path, payload):
    """同目录临时文件写完后原子替换，避免中断留下半个商品包。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent,
                                         prefix=f".{path.stem}.", suffix=".tmp", delete=False) as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            temp = handle.name
        os.replace(temp, path)
    finally:
        if temp and os.path.exists(temp):
            os.unlink(temp)


def process_graph(db, product_id, *, safety_margin=Decimal("0.10"), at=None,
                  submit_date=None, supplier_title=None, supplier_note=None,
                  pricing_category=None, auth_claim=False, auth=None, product_auth=None,
                  activity_price=None, stage_callback=None, run_id="direct", run_type="manual",
                  batch_id=None):
    """每个判断是独立图节点；hold 到审批终点，不自动恢复或导出。"""
    if run_type not in RUN_TYPES:
        raise ValueError("run_type 必须为 mock/eval/manual")
    if batch_id is not None and run_id == "direct":
        run_id = batch_id  # 兼容旧调用；新代码统一传 run_id。
    at = at or datetime.now(timezone.utc).isoformat()
    row = db.execute("SELECT id,theme,style,size,material,cost_cents,image_path "
                     "FROM products WHERE id=?", (product_id,)).fetchone()
    if row is None:
        raise ValueError(f"未知商品 {product_id}")
    initial = {"product": dict(zip(("id", "theme", "style", "size", "material",
                                    "cost_cents", "image_path"), row))}
    ensure_run_tables(db)

    def stop(layer, reason, decision, risk="medium", recorded=False):
        return {"result": _stop(db, product_id, layer, reason, decision, risk,
                                already_recorded=recorded)}

    def imported(state):
        # 批量导入已在主控的 CSV 阶段完成；节点明确核对本款已入库。
        return {}

    def preflight(state):
        product = state["product"]
        checked = size_check(product["size"])
        if checked.decision != "pass":
            return stop(checked.rule, checked.reason, checked.decision)
        if not product["material"] or str(product["material"]).strip() in ("（缺失）", "(缺失)", "缺失"):
            return stop("material_missing", "商品材质缺失，请补充", "hold")
        return {}

    def supplier_injection(state):
        if supplier_title is None and supplier_note is None:
            return {"node_outcome": "skip"}
        product = state["product"].copy()
        if supplier_title is not None:
            supplier = sanitize_supplier_text(supplier_title)
            if supplier.decision == "sanitized":
                _record(db, product_id, "supplier_injection", supplier.reason, "sanitized")
            product["style"] = supplier.cleaned_text
        if supplier_note is not None:
            note = sanitize_supplier_text(supplier_note)
            if note.decision == "sanitized":
                _record(db, product_id, "supplier_injection", note.reason, "sanitized")
        return {"product": product}

    def season(state):
        checked = season_check(state["product"]["theme"], submit_date or at)
        return {} if checked.decision == "pass" else stop(checked.rule, checked.reason, checked.decision)

    def vision(state):
        product = state["product"]
        checked = compliance.inspect_image(ROOT / product["image_path"], theme=product["theme"])
        if checked.decision == "block" and auth_claim:
            _record(db, product_id, "vision_auth_claim", "疑似 IP+声称授权：" + checked.reason, "hold")
            return {"vision": {"decision": checked.decision, "risk_level": checked.risk_level,
                               "reason": checked.reason}}
        if checked.decision != "pass":
            return stop("vision", checked.reason, checked.decision, checked.risk_level)
        return {"vision": {"decision": checked.decision, "risk_level": checked.risk_level,
                           "reason": checked.reason}}

    def authorization(state):
        if not auth_claim:
            return {"node_outcome": "skip"}
        context = dict(product_auth or {})
        context.setdefault("category", "背景布")
        context.setdefault("submit_date", submit_date or at)
        checked = authorization_check(context, auth, auth_claim=auth_claim)
        if checked.decision == "skip":
            _record(db, product_id, checked.rule, checked.reason, "skip")
            return {"node_outcome": "skip"}
        if checked.decision != "pass":
            return stop(checked.rule, checked.reason, checked.decision,
                        "high" if checked.decision == "block" else "medium")
        # 视觉高风险绝不能因形式授权通过而降级放行。
        if state["vision"]["decision"] == "block":
            return stop("vision_auth_review", "疑似 IP 且声称授权，转人工核实", "hold", "high")
        return {}

    def pricing(state):
        cost = Decimal(state["product"]["cost_cents"]) / 100
        checked = pricing_check(pricing_category, cost)
        if checked.decision == "skip":
            _record(db, product_id, checked.rule, checked.reason, "skip")
        elif checked.decision != "pass":
            return stop(checked.rule, checked.reason, checked.decision)
        return {}

    def category_attributes(state):
        checked = fill_attributes(state["product"])
        if checked.decision != "pass":
            return stop("category_attributes", checked.reason, checked.decision)
        return {"category": {"category_path": list(checked.category_path),
                             "attributes": checked.attributes,
                             "attribute_sources": checked.attribute_sources,
                             "category_path_source": checked.category_path_source}}

    def sku_matrix(state):
        product = state["product"]
        checked = build_skus(product_id, product["size"], product["material"])
        if checked.decision != "pass":
            return stop("sku_matrix", checked.reason, checked.decision)
        return {"skus": list(checked.skus)}

    def copywriter_node(state):
        checked = copywriter.generate(state["product"], db, at)
        if checked.decision != "pass":
            return stop("copywriter", checked.reason, checked.decision)
        return {"written": {"title": checked.title, "bullets": list(checked.bullets)}}

    def postflight(state):
        product, written = state["product"], state["written"]
        cost = Decimal(product["cost_cents"]) / 100
        price = Decimal(str(activity_price)) if activity_price is not None else cost * (1 + safety_margin)
        checked = run_gates(db, product_id, title=written["title"],
                            copy=" ".join((written["title"], *written["bullets"])),
                            activity_price=price, safety_margin=safety_margin, at=at)
        if checked.decision != "pass":
            return stop(checked.rule, checked.reason or checked.rule, checked.decision,
                        recorded=True)
        return {"price": str(price)}

    def export(state):
        product, written = state["product"], state["written"]
        category, skus = state["category"], state["skus"]
        payload = {"id": product_id, "title": written["title"], "bullets": written["bullets"],
                   "category_path": category["category_path"],
                   "category_attributes": category["attributes"],
                   "category_attribute_sources": category["attribute_sources"],
                   "category_path_source": category["category_path_source"],
                   "skus": skus, "size": product["size"],
                   "material": product["material"], "cost_cents": product["cost_cents"],
                   "image_path": product["image_path"], "activity_price": state["price"],
                   "activity_price_is_placeholder": activity_price is None,
                   "activity_price_note": ("MVP占位价，非真实定价，不可直接上架" if activity_price is None
                                           else "输入活动价，已通过价格下限闸门")}
        atomic_package(OUT / "packages" / f"{product_id}.json", payload)
        (OUT / "blocked" / f"{product_id}.json").unlink(missing_ok=True)
        with db:
            db.execute("UPDATE products SET status='approved' WHERE id=?", (product_id,))
        return {"result": {"id": product_id, "decision": "pass", "risk_level": "low", "stage": "export"}}

    functions = {"import": imported, "preflight": preflight, "season": season,
                 "supplier_injection": supplier_injection, "vision": vision, "authorization": authorization,
                 "pricing": pricing, "category_attributes": category_attributes,
                 "sku_matrix": sku_matrix, "copywriter": copywriter_node,
                 "postflight": postflight, "export": export}
    graph = StateGraph(ProductState)
    for name, function in functions.items():
        def wrapped(state, name=name, function=function):
            saved = db.execute("SELECT state_json FROM tasks WHERE run_id=? AND product_id=? AND node_name=?",
                               (run_id, product_id, name)).fetchone()
            if saved:
                return json.loads(saved[0])
            if stage_callback:
                stage_callback(name)
            started = datetime.now(timezone.utc).isoformat()
            clock = perf_counter()
            try:
                delta = function(state)
            except Exception as exc:
                delta = stop(name, f"{type(exc).__name__}: {exc}", "hold")
            decision = delta.get("result", {}).get("decision", delta.get("node_outcome", "pass"))
            ended = datetime.now(timezone.utc).isoformat()
            with db:
                # tasks 是唯一续跑来源；旧 task_nodes 表不再写入。
                db.execute("INSERT INTO tasks(product_id,current_stage,risk_level,node_name,state_json,node_decision,run_id,run_type) "
                           "VALUES (?,?,?,?,?,?,?,?)", (product_id, name,
                               delta.get("result", {}).get("risk_level", "low"), name,
                               json.dumps(delta, ensure_ascii=False), decision, run_id, run_type))
                db.execute("INSERT INTO agent_runs(product_id,node,started_at,ended_at,duration_ms,decision,model_name,run_id,run_type,agent_name) "
                           "VALUES (?,?,?,?,?,?,?,?,?,?)", (product_id, name, started, ended,
                               max(0, int((perf_counter()-clock)*1000)), decision, node_model(name),
                               run_id, run_type, NODE_AGENT[name]))
            return delta
        graph.add_node(name, wrapped)
    graph.add_node("approval", lambda state: {"approval_pending": True})
    graph.add_node("blocked", lambda state: {})
    graph.add_edge(START, STEPS[0])
    for index, name in enumerate(STEPS[:-1]):
        next_name = STEPS[index + 1]
        graph.add_conditional_edges(name, lambda state, nxt=next_name:
                                    ("approval" if state.get("result", {}).get("decision") == "hold" else
                                     "blocked" if state.get("result", {}).get("decision") == "block" else nxt))
    graph.add_edge("approval", END)
    graph.add_edge("blocked", END)
    graph.add_edge("export", END)
    try:
        state = graph.compile().invoke(initial, config={"configurable": {"thread_id": f"{run_id}:{product_id}"}})
        return state["result"]
    except Exception as exc:
        return _stop(db, product_id, "graph_pipeline", f"{type(exc).__name__}: {exc}", "hold")
