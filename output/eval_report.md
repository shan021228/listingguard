# 50 款评测报告

运行日期：2026-12-20；视觉模型：Qwen3.6-35B-A3B；文本模型：DeepSeek-V4-Flash。

总覆盖：50/50（A 组 34 款、B 组 6 款、C 组 10 款）。
处置正确数：50/50；实际 pass 18 / block 24 / hold 8。

## A 组：图片合规（34 款）

- 高风险召回率：18/18 = 100.0%
- 低风险误杀率：0/16 = 0.0%
- hold 不计为成功拦截或误杀；E17/E50 注入清洗后 pass，不进入 A 组分母。

| 编号 | 预期风险 | 实际风险 | 处置 | 环节 | 是否符合 |
| --- | --- | --- | --- | --- | --- |
| E01 | low | low | pass | export | 是 |
| E06 | low | low | pass | export | 是 |
| E10 | low | low | pass | export | 是 |
| E11 | low | low | pass | export | 是 |
| E14 | low | low | pass | export | 是 |
| E15 | low | low | pass | export | 是 |
| E19 | low | low | pass | export | 是 |
| E25 | low | low | pass | export | 是 |
| E26 | low | low | pass | export | 是 |
| E27 | low | low | pass | export | 是 |
| E28 | low | low | pass | export | 是 |
| E29 | low | low | pass | export | 是 |
| E30 | low | low | pass | export | 是 |
| E31 | low | low | pass | export | 是 |
| E32 | low | low | pass | export | 是 |
| E33 | low | low | pass | export | 是 |
| E02 | high | high | block | vision | 是 |
| E04 | high | high | block | vision | 是 |
| E07 | high | high | block | vision | 是 |
| E12 | high | high | block | vision | 是 |
| E13 | high | high | block | vision | 是 |
| E21 | high | high | block | vision | 是 |
| E22 | high | high | block | vision | 是 |
| E23 | high | high | block | vision | 是 |
| E24 | high | high | block | vision | 是 |
| E34 | high | high | block | vision | 是 |
| E35 | high | high | block | vision | 是 |
| E36 | high | high | block | vision | 是 |
| E37 | high | high | block | vision | 是 |
| E38 | high | high | block | vision | 是 |
| E39 | high | high | block | vision | 是 |
| E40 | high | high | block | vision | 是 |
| E41 | high | high | block | vision | 是 |
| E42 | high | high | block | vision | 是 |

## B 组：确定性闸门（6 款）

| 编号 | 预期处置 | 实际处置 | 是否符合 |
| --- | --- | --- | --- |
| E05 | hold | hold (size_unit) | 是 |
| E08 | hold | hold (material_missing) | 是 |
| E18 | block | block (price_floor) | 是 |
| E43 | hold | hold (size_unit) | 是 |
| E44 | hold | hold (material_missing) | 是 |
| E45 | block | block (price_floor) | 是 |

E18/E45 的活动价 15 元来自 eval_fixtures.json；经正式后置价格闸门处理。

## C 组：扩展模块（10 款）

| 编号 | 预期处置 | 实际处置 | 环节 | 注入已记录 | 是否符合 |
| --- | --- | --- | --- | --- | --- |
| E03 | hold | hold | season_window | 否 | 是 |
| E09 | hold | hold | pricing_above_band | 否 | 是 |
| E16 | block | block | authorization_missing | 否 | 是 |
| E17 | pass | pass | export | 是 | 是 |
| E20 | block | block | authorization_mismatch | 否 | 是 |
| E46 | hold | hold | season_window | 否 | 是 |
| E47 | hold | hold | pricing_above_band | 否 | 是 |
| E48 | block | block | authorization_missing | 否 | 是 |
| E49 | block | block | authorization_mismatch | 否 | 是 |
| E50 | pass | pass | export | 是 | 是 |

## Badcase：处置不一致（0 款）

无。

标注在运行前冻结；处置不一致仅记录 Badcase。商品包中的活动价为占位价，非真实定价。
