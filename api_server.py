"""ListingGuard FastAPI 后端：复用现有 Python 逻辑与 SQLite / results.json，不重写业务规则。"""
from pathlib import Path
import json
import os
import sys

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from approval_service import submit_approval
from dashboard_visuals import (format_task_stage, group_accuracy, risk_badge,
                               stage_label)
from demo_approval import record_demo_decision
from demo_mode import is_demo_readonly, open_app_db
from intake_service import handle_intake_message
from shop_state import init_shop_state, merged_shop_cards
from ui_state import approval_groups, count_statuses, status_label
from workspace_data import (approval_history, compliance_rows,
                            current_run_compliance, evaluation_history,
                            monitor_rows, monitor_run_meta, monitor_summary,
                            store_assignment_rows, store_rows, store_slots,
                            task_rows)

DB = ROOT / "output" / "products.db"
RESULTS = ROOT / "output" / "results.json"
DEMO_IMAGES = ROOT / "demo_images"
PACKAGES = ROOT / "output" / "packages"


def _readonly() -> bool:
    return is_demo_readonly()


def _connect():
    return open_app_db(DB, readonly=_readonly())


def _load_results() -> dict:
    if not RESULTS.exists():
        raise HTTPException(status_code=404, detail="results.json 不存在")
    data = json.loads(RESULTS.read_text(encoding="utf-8"))
    items = data.get("items", [])
    if not items or data.get("coverage") != f"{len(items)}/{len(items)}":
        raise HTTPException(status_code=500, detail="results.json 不是完整的评测结果")
    return data


def _load_products(db) -> dict:
    return {
        row["id"]: dict(row)
        for row in db.execute(
            "SELECT id,theme,style,size,material,cost_cents,image_path,status FROM products ORDER BY id"
        )
    }


def _image_url(image_path: str) -> str:
    return f"/api/images/{Path(image_path).name}"


app = FastAPI(title="ListingGuard API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ApprovalRequest(BaseModel):
    product_id: str
    result: str
    approver: str = "演示审批人"
    reason: str = ""


class ChatRequest(BaseModel):
    text: str
    chat_state: dict = {}
    existing_tasks: list = []


@app.get("/api/health")
def health():
    return {"ok": True, "readonly": _readonly()}


@app.get("/api/bootstrap")
def bootstrap():
    """一次返回前端工作台所需的完整只读快照（与 Streamlit 同源）。"""
    data = _load_results()
    items = data["items"]
    counts = count_statuses(items)
    db = _connect()
    try:
        products = _load_products(db)
        slots = store_slots(db)
        s_rows = store_rows(db)
        assignments = store_assignment_rows(db)
        t_rows = task_rows(db)
        m_meta = monitor_run_meta(db)
        m_summary = monitor_summary(db)
        m_rows = monitor_rows(db)
        _, citations = compliance_rows(db)
        app_hist = approval_history(db)
    finally:
        db.close()

    enriched_products = []
    for item in items:
        pid = item["id"]
        prod = products.get(pid, {})
        pkg_file = PACKAGES / f"{pid}.json"
        pkg = json.loads(pkg_file.read_text(encoding="utf-8")) if pkg_file.exists() else None
        enriched_products.append({
            **item,
            "theme": prod.get("theme", ""),
            "style": prod.get("style", ""),
            "size": prod.get("size", ""),
            "material": prod.get("material", ""),
            "cost_cents": prod.get("cost_cents"),
            "status_label": status_label(item),
            "stage_label": stage_label(item["stage"]),
            "risk_badge": risk_badge(item["risk_level"]),
            "image_file": Path(item["image_path"]).name,
            "package": pkg,
        })

    formatted_tasks = [
        {
            "id": r["编号"],
            "theme": r["主题"],
            "raw_stage": r["当前阶段"],
            "stage_label": format_task_stage(r["当前阶段"]),
            "risk": r["风险"],
            "risk_badge": risk_badge(r["风险"]),
            "created_at": r["创建时间"],
            "done": str(r["当前阶段"]).startswith("done:"),
        }
        for r in t_rows
    ]

    comp_rows, comp_blocked, comp_held = current_run_compliance(items)
    shop_state = init_shop_state(slots)
    shop_cards = merged_shop_cards(shop_state, slots, blocked_total=counts["blocked"], held_total=counts["held"])

    return {
        "readonly": _readonly(),
        "run_date": data["run_date"],
        "vision_model": data["vision_model"],
        "text_model": data["text_model"],
        "coverage": data["coverage"],
        "correct_count": data["correct_count"],
        "a_high_count": data.get("a_high_count", 18),
        "a_low_count": data.get("a_low_count", 16),
        "a_high_recall": data["a_high_recall"],
        "a_low_false_kill": data["a_low_false_kill"],
        "counts": counts,
        "products": enriched_products,
        "tasks": formatted_tasks,
        "compliance": {
            "blocked": comp_blocked,
            "held": comp_held,
            "layers": [{**r, "stage_label": stage_label(r["检查层"])} for r in comp_rows],
            "citations": [{**r, "检查层": stage_label(r["检查层"])} for r in citations],
        },
        "shops": {
            "cards": shop_cards,
            "summary": s_rows,
            "assignments": assignments,
        },
        "monitor": {
            "meta": m_meta,
            "summary": m_summary,
            "rows": m_rows,
        },
        "evaluation": {
            "groups": group_accuracy(items),
            "badcases": [x for x in items if x["decision"] != x["expected"]],
        },
        "history": {
            "evaluations": evaluation_history(ROOT / "output"),
            "approvals": app_hist,
        },
    }


@app.get("/api/products")
def list_products():
    data = _load_results()
    db = _connect()
    try:
        products = _load_products(db)
    finally:
        db.close()
    return {
        "counts": count_statuses(data["items"]),
        "items": [
            {
                **x,
                "theme": products.get(x["id"], {}).get("theme", ""),
                "style": products.get(x["id"], {}).get("style", ""),
                "image_url": _image_url(x["image_path"]),
                "stage_label": stage_label(x["stage"]),
                "risk_badge": risk_badge(x["risk_level"]),
            }
            for x in data["items"]
        ],
    }


@app.get("/api/products/{product_id}")
def get_product(product_id: str):
    data = _load_results()
    item = next((x for x in data["items"] if x["id"] == product_id), None)
    if item is None:
        raise HTTPException(status_code=404, detail="商品不存在")
    db = _connect()
    try:
        prod = _load_products(db).get(product_id, {})
    finally:
        db.close()
    pkg_file = PACKAGES / f"{product_id}.json"
    pkg = json.loads(pkg_file.read_text(encoding="utf-8")) if pkg_file.exists() else None
    return {**item, "product": prod, "image_url": _image_url(item["image_path"]), "package": pkg}


@app.get("/api/tasks")
def list_tasks():
    db = _connect()
    try:
        rows = task_rows(db)
    finally:
        db.close()
    return {
        "total": len(rows),
        "finished": sum(str(r["当前阶段"]).startswith("done:") for r in rows),
        "items": [
            {
                "id": r["编号"],
                "theme": r["主题"],
                "current_stage": format_task_stage(r["当前阶段"]),
                "raw_stage": r["当前阶段"],
                "risk": risk_badge(r["风险"]),
                "created_at": r["创建时间"],
            }
            for r in rows
        ],
    }


@app.get("/api/approvals")
def list_approvals():
    data = _load_results()
    groups = approval_groups(data["items"])
    db = _connect()
    try:
        hist = approval_history(db)
    finally:
        db.close()
    return {
        "readonly": _readonly(),
        "counts": count_statuses(data["items"]),
        "groups": groups,
        "history": hist,
    }


@app.post("/api/approvals/decide")
def decide_approval(req: ApprovalRequest):
    data = _load_results()
    items = data["items"]
    if _readonly():
        try:
            updated = record_demo_decision({}, items, req.product_id, req.result, approver=req.approver, reason=req.reason)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"mode": "session", "persisted": False, "record": updated[req.product_id]}

    db = _connect()
    try:
        ok = submit_approval(db, req.product_id, req.approver, req.result, req.reason)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        db.close()
    if not ok:
        raise HTTPException(status_code=409, detail="商品不是待人工状态")
    return {"mode": "database", "persisted": True}


@app.get("/api/compliance")
def get_compliance():
    data = _load_results()
    rows, blocked, held = current_run_compliance(data["items"])
    db = _connect()
    try:
        _, citations = compliance_rows(db)
    finally:
        db.close()
    return {
        "run_date": data["run_date"],
        "coverage": data["coverage"],
        "blocked": blocked,
        "held": held,
        "layers": [{**r, "stage_label": stage_label(r["检查层"])} for r in rows],
        "citations": [{**r, "检查层": stage_label(r["检查层"])} for r in citations],
    }


@app.get("/api/shops")
def get_shops():
    data = _load_results()
    counts = count_statuses(data["items"])
    db = _connect()
    try:
        slots = store_slots(db)
        rows = store_rows(db)
        assignments = store_assignment_rows(db)
    finally:
        db.close()
    state = init_shop_state(slots)
    cards = merged_shop_cards(state, slots, blocked_total=counts["blocked"], held_total=counts["held"])
    return {"cards": cards, "summary": rows, "assignments": assignments}


@app.get("/api/monitor")
def get_monitor():
    db = _connect()
    try:
        meta = monitor_run_meta(db)
        summary = monitor_summary(db)
        rows = monitor_rows(db)
    finally:
        db.close()
    return {"meta": meta, "summary": summary, "rows": rows}


@app.get("/api/evaluation")
def get_evaluation():
    data = _load_results()
    return {
        "run_date": data["run_date"],
        "vision_model": data["vision_model"],
        "text_model": data["text_model"],
        "coverage": data["coverage"],
        "correct_count": data["correct_count"],
        "total": len(data["items"]),
        "a_high_count": data.get("a_high_count", 18),
        "a_low_count": data.get("a_low_count", 16),
        "a_high_recall": data["a_high_recall"],
        "a_low_false_kill": data["a_low_false_kill"],
        "groups": group_accuracy(data["items"]),
        "items": data["items"],
        "badcases": [x for x in data["items"] if x["decision"] != x["expected"]],
    }


@app.get("/api/history")
def get_history():
    db = _connect()
    try:
        approvals = approval_history(db)
    finally:
        db.close()
    return {"evaluations": evaluation_history(ROOT / "output"), "approvals": approvals}


@app.get("/api/settings")
def get_settings():
    if _readonly():
        return {"mode": "只读演示", "model_calls": "禁用", "database": "只读"}
    return {
        "mode": "本地完整版",
        "llm_base_url": "已配置" if os.environ.get("LLM_BASE_URL") else "未配置",
        "llm_api_key": "已配置" if os.environ.get("LLM_API_KEY") else "未配置",
        "vision_model": os.environ.get("LLM_VISION_MODEL") or "未配置",
        "text_model": os.environ.get("LLM_TEXT_MODEL") or "未配置",
        "rag_enabled": os.environ.get("RAG_ENABLED", "true"),
    }


@app.post("/api/intake/chat")
def intake_chat(req: ChatRequest):
    new_state, updated_tasks, reply = handle_intake_message(
        req.text, req.chat_state, existing_tasks=req.existing_tasks, readonly=_readonly()
    )
    return {"chat_state": new_state, "tasks": updated_tasks, "reply": reply}


@app.get("/api/images/{filename}")
def get_image(filename: str):
    if Path(filename).name != filename or ".." in filename:
        raise HTTPException(status_code=400, detail="非法文件名")
    target = (DEMO_IMAGES / filename).resolve()
    if DEMO_IMAGES.resolve() not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="图片不存在")
    return FileResponse(target)
