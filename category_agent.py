"""类目属性子 Agent：检索已确认规则，绝不补造商品参数。"""
from dataclasses import dataclass
import logging
import os
from typing import Mapping

from rag import retrieve

REQUIRED = ("id", "theme", "style", "size", "material", "cost_cents", "image_path")
MISSING_VALUES = (None, "", "（缺失）", "(缺失)", "缺失")


@dataclass(frozen=True)
class CategoryResult:
    decision: str
    category_path: tuple[str, ...] = ()
    attributes: dict | None = None
    missing: tuple[str, ...] = ()
    reason: str = ""
    sources: tuple[str, ...] = ()
    attribute_sources: dict | None = None
    category_path_source: str = ""


def fill_attributes(product: Mapping):
    """平台完整路径尚无依据，只返回知识库确认的“背景布”层级。"""
    hits = []
    if os.getenv("RAG_ENABLED", "true").lower() not in ("0", "false", "off"):
        try:
            hits = retrieve("背景布 必填属性 商品编号 主题 款式 尺寸 材质 成本 图片路径",
                            "category", top_k=4, filters={"category": "背景布", "version": "v1"})
        except Exception as exc:
            logging.warning("类目规则检索失败：%s", type(exc).__name__)
    # RAG 仅提供规则引用；检索不可用时仍可使用商品原字段，不增加误挂起。
    absent = tuple(name for name in REQUIRED
                   if product.get(name) in MISSING_VALUES or
                   isinstance(product.get(name), str) and not product[name].strip())
    sources = tuple(dict.fromkeys(f"{hit['source']}/{hit['heading']}" for hit in hits))
    attrs = {name: product[name] for name in REQUIRED if name not in absent}
    attr_sources = {name: "商品字段" for name in attrs}
    path_source = "类目规则.md/背景布类目" if any(hit.get("heading") == "背景布类目" for hit in hits) else "商品类目配置：背景布"
    if absent:
        return CategoryResult("hold", ("背景布",), attrs, absent,
                              "商品必填属性缺失：" + "、".join(absent), sources,
                              attr_sources, path_source)
    # 商品自身的尺寸、材质及成本均原样复制；RAG 只提供字段要求，不覆盖实参。
    return CategoryResult("pass", ("背景布",), attrs, sources=sources,
                          attribute_sources=attr_sources, category_path_source=path_source)
