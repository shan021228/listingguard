"""明确分配多店后逐店差异化，并分别验证价格与文案。"""
from datetime import datetime, timezone
from decimal import Decimal, ROUND_UP, ROUND_HALF_UP
import json
from itertools import permutations
from pathlib import Path
import argparse

from gates import active_forbidden_terms, forbidden_words, parameter_anchor, price_floor, init_db
from pricing import PRICE_BANDS

# 六种通用使用场景只作标题排序差异，不宣称真实店铺画像或历史销量。
ANGLES = ("摄影布景", "派对装饰", "居家布置", "节日场景", "活动布置", "影棚布景")
TITLE_TEMPLATES = (
    "{angle}｜{title}", "{title}，用于{angle}", "{angle}可用的{title}",
    "{title} · {angle}", "布置{angle}的{title}", "{title}（{angle}）",
)
GRADIENT = (Decimal("-0.05"), Decimal("-0.03"), Decimal("-0.01"),
            Decimal("0.01"), Decimal("0.03"), Decimal("0.05"))
ROOT = Path(__file__).resolve().parent


def ensure_store_table(db):
    with db:
        db.execute("CREATE TABLE IF NOT EXISTS store_assignments("
                   "product_id TEXT NOT NULL REFERENCES products(id),"
                   "store_id TEXT NOT NULL,title TEXT NOT NULL,bullets_json TEXT NOT NULL,"
                   "price_cents INTEGER NOT NULL CHECK(price_cents>=0),"
                   "status TEXT NOT NULL DEFAULT 'pass',reason TEXT NOT NULL DEFAULT '',"
                   "image_order_json TEXT NOT NULL DEFAULT '[]',"
                   "created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) ,"
                   "PRIMARY KEY(product_id,store_id))")
        columns = {row[1] for row in db.execute("PRAGMA table_info(store_assignments)")}
        for name, definition in (("status", "TEXT NOT NULL DEFAULT 'pass'"),
                                 ("reason", "TEXT NOT NULL DEFAULT ''"),
                                 ("image_order_json", "TEXT NOT NULL DEFAULT '[]'")):
            if name not in columns:
                db.execute(f"ALTER TABLE store_assignments ADD COLUMN {name} {definition}")


def assign_stores(db, product_id, package, store_ids, safety_margin=Decimal("0.1"),
                  pricing_category=None):
    ensure_store_table(db)
    stores = list(store_ids)
    if not 1 <= len(stores) <= 6 or len(stores) != len(set(stores)) or any(not str(s).strip() for s in stores):
        raise ValueError("须明确指定 1–6 个互不重复的非空店铺")
    existing = {row[0]: {"store_id": row[0], "title": row[1], "bullets": json.loads(row[2]),
                         "price_cents": row[3], "status": row[4], "reason": row[5],
                         "image_order": json.loads(row[6])}
                for row in db.execute("SELECT store_id,title,bullets_json,price_cents,status,reason,image_order_json "
                                      "FROM store_assignments WHERE product_id=?", (product_id,))}
    existing_count = len(existing)
    total_stores = existing_count + sum(store not in existing for store in stores)
    if total_stores > 6:
        raise ValueError("同一商品最多分配六店")
    multi = total_stores > 1
    row = db.execute("SELECT cost_cents,size,material,status FROM products WHERE id=?", (product_id,)).fetchone()
    if row is None:
        raise ValueError("商品不存在")
    cost_cents, size, material, product_status = row
    if product_status != "approved":
        raise ValueError("仅已导出且通过检查的商品可分配店铺")
    if package.get("id") != product_id or not package.get("title") or len(package.get("bullets", [])) != 3:
        raise ValueError("商品包不完整或编号不匹配")
    if "activity_price" not in package:
        raise ValueError("已导出商品包缺少基准活动价")
    now = datetime.now(timezone.utc).isoformat()
    terms = [term for term, _ in active_forbidden_terms(db, now)]
    cost = Decimal(cost_cents) / 100
    floor = cost * (1 + Decimal(str(safety_margin)))
    base = Decimal(str(package["activity_price"]))
    if not base.is_finite() or base < 0:
        raise ValueError("基准活动价无效")
    images = list(package.get("images") or ([package["image_path"]] if package.get("image_path") else []))
    result = []
    new_index = 0
    for store in stores:
        if store in existing:
            result.append(existing[store])
            continue
        index = existing_count + new_index
        new_index += 1
        title = (TITLE_TEMPLATES[index].format(title=package["title"], angle=ANGLES[index])
                 if multi else package["title"])
        bullets = list(tuple(permutations(package["bullets"]))[index])
        image_order = ([*range(len(images))][index % len(images):] +
                       [*range(len(images))][:index % len(images)]) if images else []
        raw_price = base * (1 + (GRADIENT[index] if multi else Decimal(0)))
        price = (raw_price * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP) / 100
        reasons = []
        if price < floor:
            reasons.append(f"价格从 {price} 元上调至成本安全下限")
            price = (floor * 100).quantize(Decimal("1"), rounding=ROUND_UP) / 100
        # 分币四舍五入会使 +5% 边界高出不足半分，比较时采用同一分币精度。
        upper_limit = (base * Decimal("1.05") * 100).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP) / 100
        if price > upper_limit:
            reasons.append("成本下限超出基准价 +5%，需人工重新定价")
        if multi and pricing_category in PRICE_BANDS:
            low, high = PRICE_BANDS[pricing_category]
            if not low <= price <= high:
                reasons.append(f"价格 {price} 元超出占位竞品价带 {low}–{high} 元")
        elif multi:
            reasons.append("价带未配置，本次未做竞品价带校验（占位数据）")
        if price_floor(price, cost, safety_margin).decision != "pass":
            reasons.append("价格下限闸门未通过")
        for part in (title, *bullets):
            if forbidden_words(part, terms).decision != "pass":
                reasons.append("差异化文案命中违禁词")
                break
            anchor = parameter_anchor(part, size=size, material=material)
            if anchor.decision != "pass":
                reasons.append("差异化文案参数不符：" + anchor.reason)
                break
        invalid = any("需人工" in reason or "超出" in reason or "未通过" in reason or
                      "命中" in reason or "不符" in reason for reason in reasons)
        value = {"store_id": store, "title": title, "bullets": bullets,
                 "image_order": image_order, "price_cents": int(price * 100),
                 "status": "hold" if invalid else "pass", "reason": "；".join(reasons)}
        with db:
            db.execute("INSERT INTO store_assignments"
                       "(product_id,store_id,title,bullets_json,price_cents,status,reason,image_order_json) "
                       "VALUES (?,?,?,?,?,?,?,?)", (product_id, store, title,
                           json.dumps(bullets, ensure_ascii=False), value["price_cents"], value["status"],
                           value["reason"], json.dumps(image_order, ensure_ascii=False)))
        result.append(value)
        existing[store] = value
    return result


def assign_exported(db_path=ROOT / "output" / "products.db",
                    results_path=ROOT / "output" / "results.json",
                    packages_dir=ROOT / "output" / "packages"):
    """按最近评测实际导出款分配六店；重复执行返回已有记录。"""
    latest = json.loads(Path(results_path).read_text(encoding="utf-8"))
    ids = sorted(item["id"] for item in latest["items"]
                 if item["decision"] == "pass" and item["stage"] == "export")
    assigned = {}
    errors = {}
    with init_db(db_path) as db:
        for product_id in ids:
            try:
                package = json.loads((Path(packages_dir) / f"{product_id}.json").read_text(encoding="utf-8"))
                assigned[product_id] = assign_stores(db, product_id, package,
                                                     [f"店{i}" for i in range(1, 7)])
            except Exception as exc:
                errors[product_id] = f"{type(exc).__name__}: {exc}"
    return assigned, errors


def main():
    parser = argparse.ArgumentParser(description="把最近评测已导出商品幂等分配到六店")
    parser.add_argument("--assign-exported", action="store_true", required=True)
    parser.add_argument("--db", default=str(ROOT / "output" / "products.db"))
    args = parser.parse_args()
    assigned, errors = assign_exported(args.db)
    print(f"已导出商品 {len(assigned)} 款，店铺分配记录 {sum(map(len, assigned.values()))} 条；失败 {len(errors)} 款")
    for product_id, reason in errors.items():
        print(f"{product_id}: {reason}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
