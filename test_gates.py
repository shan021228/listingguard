import gates


def test_e05_size_no_unit_hold():
    size = "1.5x2.1（无单位）"
    result = gates.size_check(size)
    assert result.decision == "hold"


def test_e01_size_normal_pass():
    size = "150x210cm"
    result = gates.size_check(size)
    assert result.decision == "pass"


def test_size_meters_pass():
    size = "1.5x2.1m"
    result = gates.size_check(size)
    assert result.decision == "pass"


def test_size_illegal_block():
    size = "100x100cm"
    result = gates.size_check(size)
    assert result.decision == "block"


def test_e08_material_missing_hold():
    params = {"size": "150x210cm", "material": "（缺失）"}
    result = gates.parameter_anchor("圣诞背景布", **params)
    assert result.decision == "hold"


def test_copy_size_fabrication_block():
    params = {"size": "150x210cm", "material": "涤纶"}
    result = gates.parameter_anchor("尺寸240x300cm", **params)
    assert result.decision == "block"


def test_copy_material_fabrication_block():
    params = {"size": "150x210cm", "material": "涤纶"}
    result = gates.parameter_anchor("材质乙烯基", **params)
    assert result.decision == "block"


def test_copy_normal_pass():
    params = {"size": "150x210cm", "material": "涤纶"}
    result = gates.parameter_anchor("尺寸150x210cm，材质涤纶", **params)
    assert result.decision == "pass"


def test_e18_price_below_floor_block():
    values = (15, 20, 0.1)
    result = gates.price_floor(*values)
    assert result.decision == "block"


def test_price_normal_pass():
    values = (25, 20, 0.1)
    result = gates.price_floor(*values)
    assert result.decision == "pass"


def test_forbidden_word_block():
    title, terms = "最佳背景布", ["最佳"]
    result = gates.forbidden_words(title, terms)
    assert result.decision == "block"


def test_forbidden_word_pass():
    title, terms = "生日背景布", ["最佳"]
    result = gates.forbidden_words(title, terms)
    assert result.decision == "pass"

