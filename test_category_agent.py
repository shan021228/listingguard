import category_agent


HITS = [
    {"heading": "必填属性", "source": "类目规则.md"},
    {"heading": "背景布类目", "source": "类目规则.md"},
]
PRODUCT = {"id": "P1", "theme": "日常", "style": "绿叶", "size": "150x210cm",
           "material": "涤纶", "cost_cents": 1200, "image_path": "images/p1.jpg"}


def test_category_normal_fills_known_path(monkeypatch):
    monkeypatch.setattr(category_agent, "retrieve", lambda *a, **kw: HITS)
    result = category_agent.fill_attributes(PRODUCT)
    assert result.decision == "pass"
    assert result.category_path == ("背景布",)
    assert set(result.attributes) == set(category_agent.REQUIRED)


def test_category_missing_attribute_holds(monkeypatch):
    monkeypatch.setattr(category_agent, "retrieve", lambda *a, **kw: HITS)
    result = category_agent.fill_attributes({**PRODUCT, "material": "（缺失）"})
    assert result.decision == "hold"
    assert result.missing == ("material",)


def test_category_never_rewrites_product_parameters(monkeypatch):
    monkeypatch.setattr(category_agent, "retrieve", lambda *a, **kw: HITS)
    product = {**PRODUCT, "size": "240x300cm", "material": "乙烯基"}
    result = category_agent.fill_attributes(product)
    assert result.attributes["size"] == product["size"]
    assert result.attributes["material"] == product["material"]
    assert product == {**PRODUCT, "size": "240x300cm", "material": "乙烯基"}


def test_category_without_retrieved_evidence_uses_product_fields(monkeypatch):
    monkeypatch.setattr(category_agent, "retrieve", lambda *a, **kw: [])
    result = category_agent.fill_attributes(PRODUCT)
    assert result.decision == "pass"
    assert all(source == "商品字段" for source in result.attribute_sources.values())


def test_category_conflicting_rag_cannot_rewrite_product(monkeypatch):
    monkeypatch.setattr(category_agent, "retrieve", lambda *a, **kw: [
        {**HITS[0], "text": "尺寸为 240x300cm；材质乙烯基"}, HITS[1]])
    result = category_agent.fill_attributes(PRODUCT)
    assert result.attributes["size"] == "150x210cm"
    assert result.attributes["material"] == "涤纶"
