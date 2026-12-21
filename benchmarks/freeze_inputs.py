"""Freeze the 50-item runtime input包 and separate held-out scoring ground truth.

Strictly prevents label leakage:
- runtime_inputs_50.json contains ONLY runtime-visible fields (no expected, no risk label).
- scoring_truth_50.json holds ground-truth labels for offline scoring only.
- stability_sample_10.json selects 2 items each from: 正常 / 明确IP / 模糊IP / 字段缺失 / 定价异常.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESULTS_PATH = ROOT / "output" / "results.json"
OUT_DIR = Path(__file__).resolve().parent


def map_image(item: dict) -> str:
    raw = str(item.get("image_path") or "")
    name = Path(raw).name
    if (ROOT / "评测集" / "images" / name).exists():
        return f"评测集/images/{name}"
    if (ROOT / "demo_images" / name).exists():
        return f"demo_images/{name}"
    return raw


def pick_stability_10(items: list[dict]) -> list[dict]:
    normal = [i for i in items if i["decision"] == "pass" and i["group"] == "A"][:2]
    clear_ip = [i for i in items if i["stage"] == "vision" and i["expected_risk_level"] == "high" and i["group"] == "A"][:2]
    fuzzy_ip = [i for i in items if i["stage"] == "vision" and i["group"] in ("B", "C")][:2]
    if len(fuzzy_ip) < 2:
        fuzzy_ip = [i for i in items if i["stage"] == "vision" and i not in clear_ip][:2]
    missing_field = [i for i in items if i["stage"] in ("material_missing", "size_unit")][:2]
    pricing_err = [i for i in items if i["stage"] in ("price_floor", "pricing_above_band")][:2]
    selected = normal + clear_ip + fuzzy_ip + missing_field + pricing_err
    return [
        {
            "id": i["id"],
            "bucket": bucket,
        }
        for bucket, grp in [
            ("正常", normal),
            ("明确IP", clear_ip),
            ("模糊IP", fuzzy_ip),
            ("字段缺失", missing_field),
            ("定价异常", pricing_err),
        ]
        for i in grp
    ]


def main() -> None:
    data = json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
    items = data["items"]

    runtime_inputs = []
    scoring_truth = []
    for it in items:
        img_ref = map_image(it)
        # Runtime-visible fields ONLY — never include expected / expected_risk_level / decision / stage
        runtime_inputs.append(
            {
                "id": it["id"],
                "image_ref": img_ref,
                "target_stores": ["店1", "店2", "店3", "店4", "店5", "店6"],
                "note": "仅保留运行时可见字段；预期处置与风险等级已隔离至 scoring_truth_50.json",
            }
        )
        scoring_truth.append(
            {
                "id": it["id"],
                "group": it.get("group"),
                "expected_decision": it["expected"],
                "expected_risk_level": it.get("expected_risk_level"),
                "baseline_c_stage": it.get("stage"),
                "baseline_c_decision": it.get("decision"),
                "baseline_c_reason": it.get("reason", ""),
                "baseline_run_date": it.get("run_date"),
                "baseline_vision_model": it.get("vision_model"),
                "baseline_text_model": it.get("text_model"),
            }
        )

    stability_10 = pick_stability_10(items)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "runtime_inputs_50.json").write_text(
        json.dumps(
            {
                "count": len(runtime_inputs),
                "image_source_note": "本地存在 评测集/images 则用原图，否则用 demo_images/ 压缩图（需在实测日志标注）",
                "items": runtime_inputs,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    (OUT_DIR / "scoring_truth_50.json").write_text(
        json.dumps(
            {
                "count": len(scoring_truth),
                "baseline_meta": {k: data[k] for k in data if k != "items"},
                "items": scoring_truth,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    (OUT_DIR / "stability_sample_10.json").write_text(
        json.dumps({"count": len(stability_10), "items": stability_10}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Froze runtime_inputs_50.json ({len(runtime_inputs)}), scoring_truth_50.json ({len(scoring_truth)}), stability_sample_10.json ({len(stability_10)})")


if __name__ == "__main__":
    main()
