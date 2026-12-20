"""SQLite schema and four deterministic gates."""
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re
import sqlite3

@dataclass(frozen=True)
class Result:
    decision: str  # pass, block, hold
    rule: str
    reason: str = ""
    locations: tuple[tuple[int, int], ...] = ()

def init_db(path):
    db = sqlite3.connect(path)
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
    return db

def active_forbidden_terms(db, at):
    """Only terms from the latest effective rule batch (version and time)."""
    latest = db.execute(
        "SELECT version,effective_at FROM rules WHERE rule_type='forbidden_term' "
        "AND effective_at<=? ORDER BY effective_at DESC,id DESC LIMIT 1", (at,)
    ).fetchone()
    if latest is None:
        return []
    return db.execute(
        "SELECT content,version FROM rules WHERE rule_type='forbidden_term' "
        "AND version=? AND effective_at=? ORDER BY id", latest
    ).fetchall()

def forbidden_words(title, terms):
    hits = [(m.start(), m.end(), term) for term in terms if term
            for m in re.finditer(re.escape(term), title, re.IGNORECASE)]
    hits.sort()
    return (Result("block", "forbidden_term", ",".join(dict.fromkeys(h[2] for h in hits)),
                   tuple((a, b) for a, b, _ in hits)) if hits
            else Result("pass", "forbidden_term"))

SIZE = re.compile(r"(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+(?:\.\d+)?)\s*(cm|厘米|m|米)(?![a-zA-Z])", re.I)
MATERIAL = re.compile(r"(?:材质|面料)\s*[:：为是]?\s*(涤纶|乙烯基|纯棉|棉|牛津布|无纺布)")

def _cm(match):
    scale = Decimal(100) if match.group(3).lower() in ("m", "米") else Decimal(1)
    return Decimal(match.group(1))*scale, Decimal(match.group(2))*scale

def size_check(size, allowed=((150, 210), (240, 300))):
    if not size or "无单位" in size:
        return Result("hold", "size_unit", "尺寸缺少单位，请补充")
    match = SIZE.fullmatch(size.strip())
    if not match:
        if re.fullmatch(r"\d+(?:\.\d+)?\s*[xX×*]\s*\d+(?:\.\d+)?", size.strip()):
            return Result("hold", "size_unit", "尺寸缺少单位，请补充")
        return Result("block", "size_format", "尺寸格式无效")
    value = _cm(match)
    return (Result("pass", "size_allowed") if value in {(Decimal(a), Decimal(b)) for a,b in allowed}
            else Result("block", "size_allowed", f"不支持规格 {value[0]}x{value[1]}cm"))

def _normalize_material(value):
    aliases = {"纯棉": "棉"}
    value = value.strip()
    return aliases.get(value, value)

def parameter_anchor(copy, *, size, material):
    if not material or material.strip() in ("（缺失）", "(缺失)", "缺失"):
        return Result("hold", "material_missing", "商品材质缺失，请补充")
    if not size:
        return Result("hold", "size_missing", "商品尺寸缺失，请补充")
    size_match = SIZE.fullmatch(size.strip())
    if size_match is None:
        # The dedicated size gate decides whether a unit or format needs correction.
        return Result("pass", "parameter_anchor")
    expected = _cm(size_match)
    for match in SIZE.finditer(copy):
        if _cm(match) != expected:
            return Result("block", "size_mismatch", f"文案尺寸 {match.group()} 与商品参数不符",
                          ((match.start(), match.end()),))
    for match in MATERIAL.finditer(copy):
        if _normalize_material(match.group(1)) != _normalize_material(material):
            return Result("block", "material_mismatch", f"文案材质 {match.group(1)} 与商品参数不符",
                          ((match.start(1), match.end(1)),))
    return Result("pass", "parameter_anchor")

def price_floor(activity_price, cost, safety_margin):
    try:
        price, base, margin = map(lambda x: Decimal(str(x)),
                                  (activity_price, cost, safety_margin))
    except InvalidOperation:
        return Result("block", "price_invalid", "价格、成本或边际不是有效数字")
    if any(not x.is_finite() or x < 0 for x in (price, base, margin)):
        return Result("block", "price_invalid", "价格、成本和边际必须是非负有限数")
    floor = base * (1 + margin)
    return (Result("block", "price_floor", f"活动价 {price} 低于下限 {floor}")
            if price < floor else Result("pass", "price_floor"))



def run_gates(db, product_id, *, title, copy, activity_price, safety_margin,
              at, rule_version="v1"):
    """Stop at the first block or hold; record it and return the gate result."""
    row = db.execute(
        "SELECT size,material,cost_cents FROM products WHERE id=?", (product_id,)
    ).fetchone()
    if row is None:
        raise ValueError(f"unknown product: {product_id}")
    size, material, cost_cents = row
    terms = active_forbidden_terms(db, at)
    checks = (
        lambda: forbidden_words(title, [term for term, _ in terms]),
        lambda: parameter_anchor(copy, size=size, material=material),
        lambda: price_floor(activity_price, Decimal(cost_cents)/100, safety_margin),
        lambda: size_check(size),
    )
    with db:
        for check in checks:
            result = check()
            if result.decision != "pass":
                version = terms[0][1] if result.rule == "forbidden_term" and terms else rule_version
                db.execute(
                    "INSERT INTO compliance_records "
                    "(product_id,check_layer,matched_rule,disposition,rule_version) "
                    "VALUES (?,?,?,?,?)",
                    (product_id, result.rule, result.reason or result.rule,
                     result.decision, version),
                )
                return result
    return Result("pass", "all_gates")
