"""占位竞品售价带；正式版接竞品数据，并比较建议售价而非成本。"""
from decimal import Decimal, InvalidOperation
from gates import Result

PRICE_BANDS = {"婚礼花墙": (Decimal("25"), Decimal("40"))}
OPTIONS = "提价定位高端款；换小规格降低成本；放弃该款"

def pricing_check(pricing_category, cost):
    if not pricing_category:
        return Result("skip", "pricing_band", "未提供定价品类，跳过价格带检查")
    band = PRICE_BANDS.get(pricing_category)
    if band is None:
        return Result("skip", "pricing_band", f"未配置 {pricing_category} 的价格带")
    try:
        amount = Decimal(str(cost))
    except InvalidOperation:
        return Result("hold", "pricing_input", "成本无效")
    if not amount.is_finite() or amount < 0:
        return Result("hold", "pricing_input", "成本无效")
    # MVP 简化：以成本越过竞品售价上限提示异常，不能作为正式定价结论。
    if amount > band[1]:
        return Result("hold", "pricing_above_band",
                      f"成本 {amount} 元高于竞品售价带上限 {band[1]} 元。方案：{OPTIONS}")
    return Result("pass", "pricing_band", "成本未超过占位价格带上限")

