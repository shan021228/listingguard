"""本地 Chroma + BGE 检索；索引只由 --build 显式构建。"""
from functools import lru_cache
from pathlib import Path
import argparse
import hashlib
import os
import re

ROOT = Path(__file__).resolve().parent
KNOWLEDGE = ROOT / "knowledge"
DB_PATH = ROOT / "chroma_db"
FILES = {
    "category": KNOWLEDGE / "类目规则.md",
    "compliance": KNOWLEDGE / "合规判例.md",
    "shop": KNOWLEDGE / "店铺记忆.md",
}
# 实测三个正例目标分数 >=0.61，手机壳负例最高约 0.53；保留缓冲。
MIN_SIMILARITY = 0.60
FILTER_FIELDS = {"source", "category", "version"}

def split_entries(path):
    text = Path(path).read_text(encoding="utf-8-sig")
    matches = list(re.finditer(r"^##\s+(.+)$", text, re.M))
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        body = text[match.start():end].strip()
        source_match = re.search(r"^来源[：:]\s*(.+)$", body, re.M)
        version_match = re.search(r"^版本[：:]\s*(.+)$", body, re.M)
        category_match = re.search(r"^类目[：:]\s*(.+)$", body, re.M)
        if not (source_match and version_match and category_match):
            raise ValueError(f"{path.name}/{match.group(1)} 缺少条目来源、版本或类目")
        yield {
            "id": hashlib.sha256((Path(path).name + "/" + match.group(1)).encode()).hexdigest()[:24],
            "text": body,
            "source": Path(path).name,
            "heading": match.group(1).strip(),
            "category": category_match.group(1).strip(),
            "version": version_match.group(1).strip(),
        }

@lru_cache(maxsize=1)
def _resources():
    import chromadb
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(os.environ.get("EMBEDDING_MODEL", "BAAI/bge-small-zh-v1.5"))
    return chromadb.PersistentClient(path=str(DB_PATH)), model

def build_index():
    client, model = _resources()
    for name, path in FILES.items():
        entries = list(split_entries(path))
        collection = client.get_or_create_collection(name=name, metadata={"hnsw:space": "cosine"})
        if not entries:
            continue
        vectors = model.encode([entry["text"] for entry in entries], normalize_embeddings=True).tolist()
        collection.upsert(
            ids=[entry["id"] for entry in entries],
            documents=[entry["text"] for entry in entries],
            embeddings=vectors,
            metadatas=[{key: entry[key] for key in ("source", "heading", "category", "version")}
                       for entry in entries],
        )
    return {name: client.get_collection(name).count() for name in FILES}

def retrieve(query, collection, top_k=3, filters=None):
    if collection not in FILES:
        raise ValueError(f"未知知识集合：{collection}")
    if not query.strip() or top_k < 1 or not DB_PATH.exists():
        return []
    filters = dict(filters or {})
    if set(filters) - FILTER_FIELDS or any(not isinstance(v, str) for v in filters.values()):
        raise ValueError("只支持来源、类目、版本的字符串元数据过滤")
    filters.setdefault("category", "背景布")
    where = ({"$and": [{key: value} for key, value in filters.items()]}
             if len(filters) > 1 else filters)
    client, model = _resources()
    try:
        store = client.get_collection(collection)
    except Exception:
        return []
    if store.count() == 0:
        return []
    vector = model.encode(query, normalize_embeddings=True).tolist()
    result = store.query(query_embeddings=[vector], where=where,
                         n_results=min(top_k, store.count()),
                         include=["documents", "metadatas", "distances"])
    hits = []
    for text, meta, distance in zip(result["documents"][0], result["metadatas"][0], result["distances"][0]):
        score = 1 - distance
        if score >= MIN_SIMILARITY:
            hits.append({"text": text, "source": meta["source"], "heading": meta["heading"],
                         "version": meta["version"], "category": meta["category"],
                         "score": round(score, 4)})
    return hits

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="store_true", help="显式构建本地 Chroma 索引")
    args = parser.parse_args()
    if not args.build:
        parser.error("请使用 --build 构建索引")
    print(build_index())

if __name__ == "__main__":
    main()

