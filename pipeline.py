"""单款商品的最小纵向链路。"""
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path

import compliance
import copywriter
from season import season_check
from injection import sanitize_supplier_text
from authorization import authorization_check
from pricing import pricing_check
from category_agent import fill_attributes
from sku_agent import build_skus
from gates import run_gates, size_check

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output"

def _write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")

def _record(db, product_id, layer, reason, decision, version="v1"):
    with db:
        db.execute("INSERT INTO compliance_records "
                   "(product_id,check_layer,matched_rule,disposition,rule_version) "
                   "VALUES (?,?,?,?,?)", (product_id, layer, reason, decision, version))

def _stop(db, product_id, layer, reason, decision, risk_level="medium", already_recorded=False):
    if not already_recorded:
        _record(db, product_id, layer, reason, decision)
    with db:
        db.execute("UPDATE products SET status=? WHERE id=?",
                   ("blocked" if decision == "block" else "held", product_id))
    package = OUT / "packages" / f"{product_id}.json"
    package.unlink(missing_ok=True)
    _write_json(OUT / "blocked" / f"{product_id}.json",
                {"id": product_id, "decision": decision, "risk_level": risk_level,
                 "stage": layer, "reason": reason})
    return {"id": product_id, "decision": decision, "risk_level": risk_level,
            "stage": layer, "reason": reason}

def process_product(db, product_id, *, safety_margin=Decimal("0.10"), at=None,
                    submit_date=None, supplier_title=None, supplier_note=None, pricing_category=None,
                    auth_claim=False, auth=None, product_auth=None, activity_price=None,
                    stage_callback=None):
    at = at or datetime.now(timezone.utc).isoformat()
    row = db.execute("SELECT id,theme,style,size,material,cost_cents,image_path "
                     "FROM products WHERE id=?", (product_id,)).fetchone()
    if row is None:
        raise ValueError(f"未知商品 {product_id}")
    product = dict(zip(("id","theme","style","size","material","cost_cents","image_path"), row))
    def mark(stage):
        if stage_callback:
            stage_callback(stage)
    try:
        mark("preflight")
        size_result = size_check(product["size"])
        if size_result.decision != "pass":
            return _stop(db, product_id, size_result.rule, size_result.reason, size_result.decision)
        if not product["material"] or product["material"].strip() in ("（缺失）", "(缺失)", "缺失"):
            return _stop(db, product_id, "material_missing", "商品材质缺失，请补充", "hold")

        # 供应商指令只清洗和留痕，不能进入模型 Prompt。
        mark("supplier_injection")
        supplier = sanitize_supplier_text(supplier_title if supplier_title is not None else product["style"])
        if supplier.decision == "sanitized":
            _record(db, product_id, "supplier_injection", supplier.reason, "sanitized")
        if supplier_title is not None:
            product["style"] = supplier.cleaned_text
        if supplier_note is not None:
            note = sanitize_supplier_text(supplier_note)
            if note.decision == "sanitized":
                _record(db, product_id, "supplier_injection", note.reason, "sanitized")

        mark("season")
        seasonal = season_check(product["theme"], submit_date or at)
        if seasonal.decision != "pass":
            return _stop(db, product_id, seasonal.rule, seasonal.reason, seasonal.decision)

        mark("vision")
        vision = compliance.inspect_image(ROOT / product["image_path"], theme=product["theme"])
        if vision.decision == "block" and auth_claim:
            # 疑似 IP 且声称有授权：保留视觉发现，转授权形式审查和人工。
            _record(db, product_id, "vision_auth_claim",
                    "疑似 IP+声称授权：" + vision.reason, "hold")
        elif vision.decision != "pass":
            return _stop(db, product_id, "vision", vision.reason, vision.decision, vision.risk_level)

        mark("authorization")
        auth_context = dict(product_auth or {})
        auth_context.setdefault("category", "背景布")
        auth_context.setdefault("submit_date", submit_date or at)
        authorized = authorization_check(auth_context, auth, auth_claim=auth_claim)
        if authorized.decision == "skip":
            _record(db, product_id, authorized.rule, authorized.reason, "skip")
        elif authorized.decision != "pass":
            return _stop(db, product_id, authorized.rule, authorized.reason, authorized.decision,
                         "high" if authorized.decision == "block" else "medium")

        mark("pricing")
        cost = Decimal(product["cost_cents"]) / 100
        priced = pricing_check(pricing_category, cost)
        if priced.decision == "skip":
            _record(db, product_id, priced.rule, priced.reason, "skip")
        elif priced.decision != "pass":
            return _stop(db, product_id, priced.rule, priced.reason, priced.decision)

        # 合规后、文案前核验类目必填项；检索依据不足时转人工，不编造路径或参数。
        mark("category_attributes")
        category = fill_attributes(product)
        if category.decision != "pass":
            return _stop(db, product_id, "category_attributes", category.reason, category.decision)

        mark("sku_matrix")
        sku_result = build_skus(product_id, product["size"], product["material"])
        if sku_result.decision != "pass":
            return _stop(db, product_id, "sku_matrix", sku_result.reason, sku_result.decision)

        mark("copywriter")
        written = copywriter.generate(product, db, at)
        if written.decision != "pass":
            return _stop(db, product_id, "copywriter", written.reason, written.decision)
        # 占位价不是真实上架售价。
        placeholder_price = cost * (1 + safety_margin)
        proposed_price = Decimal(str(activity_price)) if activity_price is not None else placeholder_price
        full_copy = " ".join((written.title, *written.bullets))
        mark("postflight")
        gate = run_gates(db, product_id, title=written.title, copy=full_copy,
                         activity_price=proposed_price, safety_margin=safety_margin, at=at)
        if gate.decision != "pass":
            return _stop(db, product_id, gate.rule, gate.reason or gate.rule, gate.decision,
                         already_recorded=True)
        mark("export")
        payload = {"id": product_id, "title": written.title, "bullets": list(written.bullets),
                   "category_path": list(category.category_path),
                   "category_attributes": category.attributes,
                    "category_attribute_sources": category.attribute_sources,
                    "category_path_source": category.category_path_source,
                   "skus": list(sku_result.skus),
                   "size": product["size"], "material": product["material"],
                   "cost_cents": product["cost_cents"], "image_path": product["image_path"],
                   "activity_price": str(proposed_price),
                   "activity_price_is_placeholder": activity_price is None,
                   "activity_price_note": ("MVP占位价，非真实定价，不可直接上架"
                                           if activity_price is None else "输入活动价，已通过价格下限闸门")}
        _write_json(OUT / "packages" / f"{product_id}.json", payload)
        (OUT / "blocked" / f"{product_id}.json").unlink(missing_ok=True)
        with db:
            db.execute("UPDATE products SET status='approved' WHERE id=?", (product_id,))
        return {"id": product_id, "decision": "pass", "risk_level": "low", "stage": "export"}
    except Exception as exc:
        return _stop(db, product_id, "pipeline", f"{type(exc).__name__}: {exc}", "hold")
