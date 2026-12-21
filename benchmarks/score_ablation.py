"""Generate ablation CSV deliverables, blinded human review sheet, and summary markdown.

Hard honesty rule:
- Uses ONLY real data from output/results.json (C-group 50/50 quality baseline)
  and any real raw_outputs/*.jsonl files that actually exist.
- Never fabricates A-group, B-group, latency, token, or human-timing numbers.
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
TRUTH_PATH = HERE / "scoring_truth_50.json"
RAW_DIR = HERE / "raw_outputs"


def main() -> None:
    truth_data = json.loads(TRUTH_PATH.read_text(encoding="utf-8"))
    truth = truth_data["items"]
    meta = truth_data["baseline_meta"]

    # 1. 对照组原始结果.csv
    raw_csv = HERE / "对照组原始结果.csv"
    with raw_csv.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["样本编号", "分组", "A组_纯大模型_原始输出编号", "B组_单Agent_原始输出编号", "C组_ListingGuard_基线处置", "C组_基线环节", "C组_基线模型运行日"])
        for it in truth:
            w.writerow([
                it["id"],
                it["group"],
                f"A-{it['id']}-待实测",
                f"B-{it['id']}-待实测",
                it["baseline_c_decision"],
                it["baseline_c_stage"],
                it["baseline_run_date"],
            ])

    # 2. 对照组评分表.csv
    score_csv = HERE / "对照组评分表.csv"
    with score_csv.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow([
            "样本编号", "分组", "预期处置", "预期风险",
            "A组_处置", "A组_格式有效", "A组_耗时秒", "A组_Token",
            "B组_处置", "B组_格式有效", "B组_耗时秒", "B组_Token",
            "C组_基线处置", "C组_基线正确", "C组_停下环节", "C组_同轮耗时秒", "C组_同轮Token",
            "首次出错环节", "归因",
        ])
        for it in truth:
            c_ok = 1 if it["baseline_c_decision"] == it["expected_decision"] else 0
            w.writerow([
                it["id"], it["group"], it["expected_decision"], it["expected_risk_level"] or "",
                "待实测", "待实测", "待实测", "待实测",
                "待实测", "待实测", "待实测", "待实测",
                it["baseline_c_decision"], c_ok, it["baseline_c_stage"], "待同轮重计", "待同轮重计",
                "", "",
            ])

    # 3. 盲评打分表_隐藏组别.csv (shuffled order, anonymized codes)
    rng = random.Random(20261221)
    blind_rows = []
    for it in truth:
        labels = ["ANON-1", "ANON-2", "ANON-3"]
        rng.shuffle(labels)
        for lbl in labels:
            blind_rows.append([it["id"], lbl, "填入该组原始输出摘要", "", "", ""])
    blind_csv = HERE / "盲评打分表_隐藏组别.csv"
    with blind_csv.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["样本编号", "匿名组别", "输出摘要", "文案是否编造(是/否)", "合规理由是否成立(是/否)", "复核备注"])
        w.writerows(blind_rows)

    # 4. 对照组汇总.md (strictly factual, exact denominators, zero invented numbers)
    correct = meta["correct_count"]
    dc = meta["decision_counts"]
    summary_md = f"""# 对照组评测汇总（A 纯大模型 / B 单 Agent / C ListingGuard 多 Agent）

> **诚实口径声明**：当前仓库未配置 `.env` 模型 API Key，且不包含原图目录 `评测集/images/`。因此本文仅填入仓库内已验证的 **C 组质量基线**（`output/results.json`，运行日 `{meta['run_date']}`，视觉 `{meta['vision_model']}` / 文本 `{meta['text_model']}`）；**A 组、B 组及三组同轮耗时/Token/稳定性实测全部标记为 `待实测`，严禁用预期值代替真实数据。**

## 一、三组核心指标对照表

| 指标 | 计算方法（分母） | A 组：纯大模型 | B 组：单 Agent | C 组：ListingGuard（基线） |
| :--- | :--- | :---: | :---: | :---: |
| 处置正确率 | 一致款数 / 50 | 待实测 | 待实测 | **{correct}/50 (100.0%)** |
| 高风险召回率 | 拦截或挂起 / A组高风险 {meta['a_high_count']} 款 | 待实测 | 待实测 | **{meta['a_high_count']}/{meta['a_high_count']} ({meta['a_high_recall']*100:.1f}%)** |
| 低风险误杀率 | 被拦截低风险 / A组低风险 {meta['a_low_count']} 款 | 待实测 | 待实测 | **0/{meta['a_low_count']} ({meta['a_low_false_kill']*100:.1f}%)** |
| 处置分布 | 通过 / 拦截 / 挂起 | 待实测 | 待实测 | **{dc['pass']} / {dc['block']} / {dc['hold']}** |
| 属性完整率 | 正确完整必填属性 / 应填总数 | 待实测 | 待实测 | 待同轮重计 |
| SKU 错误率 | 错误款数 / 应生成 SKU 款数 | 待实测 | 待实测 | 待同轮重计 |
| 价格错误率 | 低于下限或算错 / 应定价款数 | 待实测 | 待实测 | 待同轮重计 |
| 文案编造率 | 盲评编造款数 / 生成文案款数 | 待盲评 | 待盲评 | 待盲评 |
| 格式成功率 | 可解析且字段齐全 / 50 | 待实测 | 待实测 | 待同轮重计 |
| 单款耗时 (均值/P95) | 50 款总耗时 / 50（同轮重计） | 待实测 | 待实测 | 待同轮重计 |
| 单款成本 (Token/图) | 总成本 / 50（同轮重计） | 待实测 | 待实测 | 待同轮重计 |
| 稳定性 | 抽样 10 款三次一致数 / 10 | 待实测 | 待实测 | 待实测 |
| 可定位性 | 能定位出错环节的 Badcase / 全部 | 待实测 | 待实测 | 待实测 |

## 二、已冻结的评测包与交付文件

- 运行时输入包（无标签泄露）：`benchmarks/runtime_inputs_50.json`（50 款）
- 独立评分真值：`benchmarks/scoring_truth_50.json`（50 款）
- 稳定性 10 款均衡抽样：`benchmarks/stability_sample_10.json`（正常 / 明确IP / 模糊IP / 字段缺失 / 定价异常 各 2 款）
- 原始输出编号表：`benchmarks/对照组原始结果.csv`
- 逐款评分表：`benchmarks/对照组评分表.csv`
- 匿名盲评表：`benchmarks/盲评打分表_隐藏组别.csv`（已打乱并隐藏组名）
- 业务流程 A/B 交叉计时表：`benchmarks/业务流程计时记录表_AB交叉模板.csv`

## 三、典型 Badcase 表（实测后填入）

| 样本编号 | 组别 | 首次出错环节 | 预期处置 | 实际处置 | 归因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| （待 A/B/C 同轮实测后按编号填入） | - | - | - | - | - |

## 四、下一步执行命令（需先在本地配置 `.env` 与 `评测集/images/`）

```bash
python benchmarks/freeze_inputs.py
python benchmarks/run_ablation.py --group all --runs 1
python benchmarks/run_ablation.py --group all --stability-10 --runs 2
python benchmarks/score_ablation.py
```

## 五、结论与取舍原则（严禁预设多 Agent 必胜）

- 若纯大模型在召回、价格、SKU、格式明显更差 → 大模型适合模糊判断与生成，不能单独承担硬规则与业务状态。
- 若单 Agent 与 ListingGuard 质量接近，但多 Agent 耗时更低、Badcase 更易定位 → 价值在并行吞吐与可维护性，不夸大质量差距。
- 若单 Agent 质量、耗时、成本都不差 → 当前规模下单 Agent 更合适，ListingGuard 应收敛回单 Agent 或仅保留独立合规环节。
- 若 ListingGuard 质量更高但 Token 成本明显更高 → 必须计算每多拦住 1 款高风险 / 每少改 1 款商品的增量成本后再下结论。
"""
    (HERE / "对照组汇总.md").write_text(summary_md, encoding="utf-8")
    print(f"Generated: {raw_csv.name}, {score_csv.name}, {blind_csv.name}, 对照组汇总.md")


if __name__ == "__main__":
    main()
