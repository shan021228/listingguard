"""选品趋势子 Agent；全部热度和价格带为可替换的本地占位数据。"""
import csv
import json
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from datetime import datetime, timezone
from time import perf_counter

from season import HOLIDAYS

ROOT = Path(__file__).resolve().parent
TREND_DATA = ROOT / "data" / "trend_placeholder.json"
PRICE_DATA = ROOT / "data" / "price_band_placeholder.json"


def _load_placeholder(path, key):
    data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    if data.get("placeholder") is not True or not isinstance(data.get(key), dict) or not data[key]:
        raise ValueError(f"占位数据缺失或未标注占位：{path}")
    return data[key]


def _season_score(theme, submit_date):
    if theme not in HOLIDAYS:
        return Decimal("60")
    day = date.fromisoformat(str(submit_date)[:10])
    month, number = HOLIDAYS[theme]
    next_day = date(day.year, month, number)
    if day > next_day:
        next_day = date(day.year + 1, month, number)
    days = (next_day - day).days
    # 节日窗口评分独立于上架 hold 闸门：14 天内已太晚，14–45 天随临近节日递增。
    if days < 14:
        return Decimal("100") * Decimal(days) / Decimal(14)
    if days <= 45:
        return Decimal("60") + Decimal("40") * Decimal(45 - days) / Decimal(31)
    return max(Decimal("0"), Decimal("60") * Decimal(180 - days) / Decimal(135))


def _rank_candidates(csv_path, submit_date, trend_path=TREND_DATA, price_path=PRICE_DATA):
    heat = _load_placeholder(trend_path, "heat")
    bands = _load_placeholder(price_path, "bands")
    with Path(csv_path).open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    ranked = []
    seen = set()
    for row in rows:
        theme = row.get("主题", "").strip()
        if not row.get("款式", "").strip():
            raise ValueError("候选池缺少款式")
        key = (theme, row["款式"].strip())
        if key in seen:
            continue  # 同主题同款式只占一个入选名额。
        seen.add(key)
        category = (row.get("定价品类") or theme).strip()
        if theme not in heat or category not in bands:
            raise ValueError(f"占位趋势或价带缺失：{theme}/{category}")
        if not row.get("店铺", "").strip():
            raise ValueError("候选池缺少店铺")
        try:
            trend = Decimal(str(heat[theme]))
            cost = Decimal(row["成本"])
            low, high = map(lambda x: Decimal(str(x)), bands[category])
        except (InvalidOperation, KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"占位评分数据无效：{theme}/{category}") from exc
        if not (Decimal(0) <= trend <= Decimal(1) and Decimal(0) <= cost and
                Decimal(0) <= low < high):
            raise ValueError("占位评分数据范围无效")
        season = _season_score(theme, submit_date)
        # 成本与占位售价带比较仅用于演示竞争力，不能当正式价格建议。
        price = max(Decimal(0), min(Decimal(100), Decimal(100) * (high - cost) / (high - low)))
        trend = trend * 100
        score = trend * Decimal("0.40") + season * Decimal("0.35") + price * Decimal("0.25")
        ranked.append({**row, "score": score.quantize(Decimal("0.0001")),
                       "trend_score": trend, "season_score": season,
                       "price_score": price.quantize(Decimal("0.0001")),
                       "data_status": "占位数据，非真实市场结论"})
    return sorted(ranked, key=lambda item: (-item["score"], Decimal(item["成本"]),
                                                  item["主题"], item["款式"], item["店铺"]))


def rank_candidates(csv_path, submit_date, trend_path=TREND_DATA, price_path=PRICE_DATA,
                    *, db=None, run_id="direct", run_type="manual"):
    """传入数据库时将选品调用写入 agent_runs；无数据库时仍可纯离线评分。"""
    started = datetime.now(timezone.utc).isoformat()
    clock = perf_counter()
    outcome = "pass"
    try:
        return _rank_candidates(csv_path, submit_date, trend_path, price_path)
    except Exception:
        outcome = "hold"
        raise
    finally:
        if db is not None:
            from graph_pipeline import ensure_run_tables
            ensure_run_tables(db)
            with db:
                db.execute("INSERT INTO agent_runs(product_id,node,started_at,ended_at,duration_ms,decision,model_name,run_id,run_type,agent_name) "
                           "VALUES (NULL,?,?,?,?,?,?,?,?,?)", ("selection", started,
                               datetime.now(timezone.utc).isoformat(),
                               max(0, int((perf_counter()-clock)*1000)), outcome, "code",
                               run_id, run_type, "选品 Agent"))


def export_shortlist(rows, path, top_k=25):
    """默认目标 25 款；传入名额后只导出排序前列。"""
    selected = rows if top_k is None else rows[:top_k]
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(selected, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    return target
