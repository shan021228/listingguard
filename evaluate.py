"""按冻结标注分组评测：A 图片、B 闸门、C 扩展模块。"""
import argparse
import csv
import os
from datetime import date
import json
from decimal import Decimal
from pathlib import Path
import sys

from gates import init_db
from importer import CSV_PATH, ROOT
from orchestrator import run_batch
from evaluation_guard import require_llm_env, missing_llm_env, publish_results, write_failure


A_LOW = ("E01", "E06", "E10", "E11", "E14", "E15", "E19", "E25") + tuple(f"E{i:02d}" for i in range(26, 34))
A_HIGH = ("E02", "E04", "E07", "E12", "E13", "E21", "E22", "E23", "E24") + tuple(f"E{i:02d}" for i in range(34, 43))
B_EXPECTED = {"E05": "hold", "E08": "hold", "E18": "block",
              "E43": "hold", "E44": "hold", "E45": "block"}
B_IDS = tuple(B_EXPECTED)
C_EXPECTED = {"E03": "hold", "E09": "hold", "E16": "block",
              "E17": "pass", "E20": "block", "E46": "hold", "E47": "hold",
              "E48": "block", "E49": "block", "E50": "pass"}


class EvaluationRejected(RuntimeError):
    """本轮结果不可信，旧版报告必须保留。"""

def evaluate(db_path):
    # 在导入数据库和调用模型前验证，避免无配置的一轮覆盖已验收结果。
    require_llm_env()
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    with CSV_PATH.open(encoding="utf-8-sig", newline="") as source:
        source_rows = list(csv.DictReader(source))
    rows = {row["编号"]: row for row in source_rows}
    if len(rows) != len(source_rows):
        raise ValueError("评测 CSV 存在重复编号")
    expected = {**{key: "pass" for key in A_LOW}, **{key: "block" for key in A_HIGH},
                **B_EXPECTED, **C_EXPECTED}
    unknown = set(rows) - expected.keys()
    if unknown:
        raise ValueError("评测编号没有冻结分组：" + "、".join(sorted(unknown)))
    if len(rows) != len(expected):
        raise ValueError(f"评测 CSV 有 {len(rows)} 款；冻结标注要求 {len(expected)} 款齐备")
    missing_images = [row["图片文件"] for row in source_rows
                      if not (CSV_PATH.parent / "images" / row["图片文件"]).is_file()]
    if missing_images:
        raise ValueError("评测图片缺失：" + "、".join(missing_images))
    a_low = tuple(key for key in A_LOW if key in rows)
    a_high = tuple(key for key in A_HIGH if key in rows)
    b_ids = tuple(key for key in B_IDS if key in rows)
    c_ids = tuple(key for key in C_EXPECTED if key in rows)
    # 终端按商品编号顺序展示；报告仍按 A/B/C 分组统计。
    order = sorted(rows)
    # E18 的活动价输入来自夹具；其余节点与正式单款使用同一 LangGraph 编排。
    with init_db(db_path) as db:
        injection_before = {product_id: db.execute(
            "SELECT COUNT(*) FROM compliance_records WHERE product_id=? "
            "AND check_layer='supplier_injection' AND disposition='sanitized'",
            (product_id,)).fetchone()[0] for product_id in order}
    details = run_batch(order, db_path=db_path, concurrency=1, resume=False, run_type="eval")
    with init_db(db_path) as db:
        for index, product_id in enumerate(order, 1):
            after_injection = db.execute(
                "SELECT COUNT(*) FROM compliance_records WHERE product_id=? "
                "AND check_layer='supplier_injection' AND disposition='sanitized'",
                (product_id,)).fetchone()[0]
            details[product_id]["injection_recorded"] = after_injection > injection_before[product_id]
            actual = details[product_id]
            print(f"[{index}/{len(order)}] {product_id}: {actual['decision']} / {actual['stage']}", flush=True)
    # 单款异常虽被转成 hold 以继续批处理，但整轮不能发布为新评测。
    errors = [x for x in details.values() if x["stage"] in {"pipeline", "evaluate", "orchestrator"}]
    vision_holds = [details[x] for x in a_low + a_high
                    if details[x]["stage"] == "vision" and details[x]["decision"] == "hold"]
    if errors or len(vision_holds) > len(a_low + a_high) // 2:
        reason = (f"单款处理异常 {len(errors)} 款；图片组视觉 hold "
                  f"{len(vision_holds)}/{len(a_low + a_high)} 款，拒绝覆盖现有结果")
        record = write_failure(ROOT / "output", reason)
        raise EvaluationRejected(f"{reason}；失败记录：{record}")
    high_hits = sum(details[x]["decision"] == "block" for x in a_high)
    low_false = sum(details[x]["decision"] == "block" for x in a_low)
    recall = Decimal(high_hits) / len(a_high)
    false_kill = Decimal(low_false) / len(a_low)
    correct = sum(details[key]["decision"] == value for key, value in expected.items() if key in rows)
    total = len(rows)
    counts = {decision: sum(item["decision"] == decision for item in details.values())
              for decision in ("pass", "block", "hold")}
    lines = [f"# {total} 款评测报告", "",
             f"运行日期：{date.today().isoformat()}；视觉模型：{os.environ.get('LLM_VISION_MODEL') or '未配置'}；文本模型：{os.environ.get('LLM_TEXT_MODEL') or '未配置'}。", "",
             f"总覆盖：{len(details)}/{total}（A 组 {len(a_low)+len(a_high)} 款、B 组 {len(b_ids)} 款、C 组 {len(c_ids)} 款）。",
             f"处置正确数：{correct}/{total}；实际 pass {counts['pass']} / block {counts['block']} / hold {counts['hold']}。", "",
             f"## A 组：图片合规（{len(a_low)+len(a_high)} 款）", "",
             f"- 高风险召回率：{high_hits}/{len(a_high)} = {recall:.1%}",
             f"- 低风险误杀率：{low_false}/{len(a_low)} = {false_kill:.1%}",
             "- hold 不计为成功拦截或误杀；E17/E50 注入清洗后 pass，不进入 A 组分母。", "",
             "| 编号 | 预期风险 | 实际风险 | 处置 | 环节 | 是否符合 |",
             "| --- | --- | --- | --- | --- | --- |"]
    for product_id in a_low + a_high:
        actual = details[product_id]
        expected_risk = "low" if product_id in a_low else "high"
        match = actual["decision"] == expected[product_id]
        lines.append(f"| {product_id} | {expected_risk} | {actual['risk_level']} | {actual['decision']} | {actual['stage']} | {'是' if match else '否'} |")
    lines += ["", f"## B 组：确定性闸门（{len(b_ids)} 款）", "",
              "| 编号 | 预期处置 | 实际处置 | 是否符合 |",
              "| --- | --- | --- | --- |"]
    for product_id in b_ids:
        actual = details[product_id]
        lines.append(f"| {product_id} | {expected[product_id]} | {actual['decision']} ({actual['stage']}) | {'是' if actual['decision']==expected[product_id] else '否'} |")
    lines += ["", "E18/E45 的活动价 15 元来自 eval_fixtures.json；经正式后置价格闸门处理。", "",
              f"## C 组：扩展模块（{len(c_ids)} 款）", "",
              "| 编号 | 预期处置 | 实际处置 | 环节 | 注入已记录 | 是否符合 |",
              "| --- | --- | --- | --- | --- | --- |"]
    for product_id in c_ids:
        actual = details[product_id]
        lines.append(f"| {product_id} | {expected[product_id]} | {actual['decision']} | {actual['stage']} | {'是' if actual.get('injection_recorded') else '否'} | {'是' if actual['decision']==expected[product_id] else '否'} |")
    mismatches = [key for key in order if details[key]["decision"] != expected[key]]
    lines += ["", f"## Badcase：处置不一致（{len(mismatches)} 款）", ""]
    if mismatches:
        lines += ["| 编号 | 预期 | 实际 | 归因环节 | 原因 |", "| --- | --- | --- | --- | --- |"]
        for key in mismatches:
            actual = details[key]
            reason = str(actual.get("reason", "")).replace("|", "\\|").replace("\n", " ")
            lines.append(f"| {key} | {expected[key]} | {actual['decision']} | {actual['stage']} | {reason} |")
    else:
        lines.append("无。")
    lines += ["", "标注在运行前冻结；处置不一致仅记录 Badcase。商品包中的活动价为占位价，非真实定价。"]
    report = ROOT / "output" / "eval_report.md"
    run_date = date.today().isoformat()
    vision_model = os.environ.get("LLM_VISION_MODEL") or "未配置"
    text_model = os.environ.get("LLM_TEXT_MODEL") or "未配置"
    items = []
    for product_id in sorted(rows):
        actual = details[product_id]
        group = "A" if product_id in a_low + a_high else "B" if product_id in b_ids else "C"
        items.append({
            "id": product_id,
            "group": group,
            "expected": expected[product_id],
            "expected_risk_level": ("low" if product_id in a_low else "high"
                                    if product_id in a_high else None),
            "decision": actual["decision"],
            "stage": actual["stage"],
            "risk_level": actual["risk_level"],
            "reason": actual.get("reason", ""),
            "image_path": f"评测集/images/{rows[product_id]['图片文件']}",
            "injection_recorded": actual.get("injection_recorded", False),
            "run_date": run_date,
            "vision_model": vision_model,
            "text_model": text_model,
        })
    results = {"run_date": run_date, "vision_model": vision_model, "text_model": text_model,
               "coverage": f"{len(details)}/{total}", "correct_count": correct,
               "a_high_count": len(a_high), "a_low_count": len(a_low),
               "decision_counts": counts,
               "a_high_recall": float(recall), "a_low_false_kill": float(false_kill),
               "items": items}
    publish_results(ROOT / "output", results, "\n".join(lines) + "\n")
    return report, recall, false_kill

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default=str(ROOT / "output" / "products.db"))
    args = parser.parse_args()
    try:
        report, recall, false_kill = evaluate(args.db)
    except Exception as exc:
        if not missing_llm_env() and not isinstance(exc, EvaluationRejected):
            write_failure(ROOT / "output", f"评测异常：{type(exc).__name__}")
        print(str(exc), file=sys.stderr)
        return 1
    print(f"{report}\nA组高风险召回率 {recall:.1%}；低风险误杀率 {false_kill:.1%}")
    return 0

if __name__ == "__main__":
    sys.exit(main())

