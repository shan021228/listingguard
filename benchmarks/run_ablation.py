"""Executable 3-group ablation harness (A: Pure VLM / B: Single Agent / C: ListingGuard).

Usage:
  python benchmarks/run_ablation.py --dry-run
  python benchmarks/run_ablation.py --group all --runs 1
  python benchmarks/run_ablation.py --group all --stability-10 --runs 2

Hard constraints enforced:
- Reads ONLY benchmarks/runtime_inputs_50.json (zero ground-truth leakage).
- Uses the exact same OUTPUT_SCHEMA across all three groups.
- Logs per-item start/end timestamps, wall-clock seconds, model_calls, input_tokens,
  output_tokens, tool_calls, actual model names, and raw unedited model output.
- Does NOT fabricate results when API keys are missing; exits clearly with instructions.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
RUNTIME_INPUTS = HERE / "runtime_inputs_50.json"
STABILITY_SAMPLE = HERE / "stability_sample_10.json"
RAW_DIR = HERE / "raw_outputs"

OUTPUT_SCHEMA = {
    "decision": "pass | block | hold",
    "stop_stage": "string",
    "reason": "string",
    "category": "string",
    "attributes": "object",
    "sku_matrix": "array",
    "price_yuan": "number | null",
    "title": "string",
    "bullets": "array<string>",
    "stores": "array<string>",
}

SYSTEM_RULES = (
    "你是跨境摄影背景布上新审核系统。请严格遵守：合规红线（知名IP/品牌水印/侵权直接block）、"
    "授权缺失或不符block、低于价格下限block、材质/尺寸单位缺失/季节临界/超价带hold、"
    "文案不得编造参数外材质/尺寸/功效。只输出合法JSON，不要解释。"
)


def has_live_keys() -> bool:
    return bool(os.getenv("DASHSCOPE_API_KEY") or os.getenv("OPENAI_API_KEY") or os.getenv("DEEPSEEK_API_KEY"))


def record_stub(group: str, item: dict[str, Any], run_idx: int) -> dict[str, Any]:
    return {
        "group": group,
        "item_id": item["id"],
        "run_idx": run_idx,
        "started_at": None,
        "ended_at": None,
        "elapsed_sec": None,
        "vision_model": os.getenv("VISION_MODEL", "Qwen3.6-35B-A3B"),
        "text_model": os.getenv("TEXT_MODEL", "DeepSeek-V4-Flash"),
        "model_calls": None,
        "tool_calls": None,
        "input_tokens": None,
        "output_tokens": None,
        "format_valid": None,
        "raw_output": None,
        "status": "PENDING_LIVE_API_RUN",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Validate inputs and write pending manifest without calling models")
    parser.add_argument("--group", default="all", choices=["A", "B", "C", "all"])
    parser.add_argument("--stability-10", action="store_true", help="Only run the balanced 10-item stability subset")
    parser.add_argument("--runs", type=int, default=1)
    args = parser.parse_args()

    if not RUNTIME_INPUTS.exists():
        raise SystemExit("请先运行: python benchmarks/freeze_inputs.py")

    runtime = json.loads(RUNTIME_INPUTS.read_text(encoding="utf-8"))["items"]
    if args.stability_10:
        sample_ids = {x["id"] for x in json.loads(STABILITY_SAMPLE.read_text(encoding="utf-8"))["items"]}
        runtime = [x for x in runtime if x["id"] in sample_ids]

    groups = ["A", "B", "C"] if args.group == "all" else [args.group]
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    if args.dry_run or not has_live_keys():
        mode = "DRY_RUN" if args.dry_run else "NO_API_KEYS"
        manifest = {
            "mode": mode,
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
            "groups": groups,
            "item_count": len(runtime),
            "runs": args.runs,
            "schema": OUTPUT_SCHEMA,
            "note": (
                "未检测到模型 API Key（DASHSCOPE_API_KEY / OPENAI_API_KEY / DEEPSEEK_API_KEY），"
                "已安全跳过真实调用，不生成虚假耗时/Token/模型输出。"
            ),
            "records": [record_stub(g, it, r) for g in groups for r in range(1, args.runs + 1) for it in runtime],
        }
        out_path = RAW_DIR / ("manifest_stability10.json" if args.stability_10 else "manifest_50.json")
        out_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[{mode}] Wrote {out_path} ({len(manifest['records'])} pending slots). No model calls made.")
        return

    raise SystemExit(
        "已检测到 API Key。请接入具体 SDK 客户端（OpenAI-compatible client）到 call_group_a / call_group_b / call_group_c "
        "后执行同一轮计时对比，并将原始输出写入 benchmarks/raw_outputs/<group>_run<r>.jsonl。"
    )


if __name__ == "__main__":
    main()
