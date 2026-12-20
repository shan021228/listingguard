"""纯代码 SKU 矩阵；只组合已确认的合法尺寸与材质。"""
from dataclasses import dataclass
import re

from gates import SIZE, _cm, size_check

MATERIAL_CODES = {"涤纶": "PL", "乙烯基": "VN"}


@dataclass(frozen=True)
class SKUResult:
    decision: str
    skus: tuple[dict, ...] = ()
    reason: str = ""


def _items(value):
    return [value] if isinstance(value, str) or value is None else list(value)


def build_skus(product_id, sizes, materials):
    sizes, materials = _items(sizes), _items(materials)
    if not materials or any(not value or str(value).strip() in ("（缺失）", "(缺失)", "缺失")
                            for value in materials):
        return SKUResult("hold", reason="SKU 材质缺失，请补充")
    if not sizes:
        return SKUResult("hold", reason="SKU 尺寸缺失，请补充")
    if not product_id or not re.fullmatch(r"[A-Za-z0-9_-]+", str(product_id)):
        return SKUResult("block", reason="商品编号不能安全生成 SKU 编码")
    canonical_sizes = []
    for value in sizes:
        checked = size_check(value)
        if checked.decision != "pass":
            return SKUResult(checked.decision, reason=checked.reason)
        width, height = _cm(SIZE.fullmatch(value.strip()))
        canonical_sizes.append(f"{int(width)}x{int(height)}cm")
    canonical_materials = []
    for value in materials:
        material = str(value).strip()
        if material not in MATERIAL_CODES:
            return SKUResult("block", reason=f"SKU 材质尚未确认合法：{material}")
        canonical_materials.append(material)
    skus = []
    for size in dict.fromkeys(canonical_sizes):
        for material in dict.fromkeys(canonical_materials):
            dimension = size[:-2].replace("x", "X")
            code = f"{product_id}-{dimension}-{MATERIAL_CODES[material]}"
            skus.append({"code": code, "size": size, "material": material})
    return SKUResult("pass", tuple(skus))
