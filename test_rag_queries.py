"""四条知识召回验收查询，输出标题和相似度。"""
from rag import retrieve

CHECKS = (
    ("卡通形象是否侵权", "compliance", "卡通与影视形象"),
    ("南瓜元素是否可用", "compliance", "通用节日元素"),
    ("背景布必填属性", "category", "必填属性"),
)

def main():
    for query, collection, heading in CHECKS:
        hits = retrieve(query, collection, top_k=3)
        found = any(heading == hit["heading"] for hit in hits)
        print(f"{query}: {'PASS' if found else 'FAIL'} → "
              f"{[(hit['heading'], hit['score']) for hit in hits]}")
        assert found, f"未召回：{heading}"
    negative = retrieve("手机壳材质要求", "category", top_k=3)
    print("手机壳材质要求:", "PASS" if not negative else "FAIL", "→",
          [(hit["heading"], hit["score"]) for hit in negative])
    assert not negative

if __name__ == "__main__":
    main()

