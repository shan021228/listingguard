from sku_agent import build_skus


def test_sku_combination_count_and_unique_codes():
    result = build_skus("P1", ["150x210cm", "240x300cm"], ["涤纶", "乙烯基"])
    assert result.decision == "pass"
    assert len(result.skus) == 4
    assert len({item["code"] for item in result.skus}) == 4


def test_sku_normalizes_meters_without_duplicate_code():
    result = build_skus("P1", ["150x210cm", "1.5x2.1m"], "涤纶")
    assert result.decision == "pass"
    assert len(result.skus) == 1


def test_sku_invalid_size_blocks():
    assert build_skus("P1", "100x100cm", "涤纶").decision == "block"


def test_sku_missing_material_holds():
    assert build_skus("P1", "150x210cm", "（缺失）").decision == "hold"


def test_sku_unconfirmed_material_blocks():
    assert build_skus("P1", "150x210cm", "未知材质").decision == "block"


def test_single_product_variant_only_and_stable_code():
    first = build_skus("P1", "150x210cm", "涤纶")
    second = build_skus("P1", "150x210cm", "涤纶")
    assert len(first.skus) == 1
    assert first.skus == second.skus
