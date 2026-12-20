"""低风险商品文案生成与确定性复核。"""
from dataclasses import dataclass
import json
import os
import logging

from compliance import _chat
from gates import active_forbidden_terms, forbidden_words, parameter_anchor

@dataclass(frozen=True)
class CopyResult:
    decision: str
    title: str = ""
    bullets: tuple[str, ...] = ()
    reason: str = ""

PROMPT = """为背景布商品生成一个标题和恰好三条卖点。只输出 JSON 对象：
{"title":"标题","bullets":["卖点1","卖点2","卖点3"]}。
不要出现任何 IP、品牌、角色名称或违禁宣称。
尺寸和材质必须使用给定参数，不得补造其他数字或材质。"""

def _parse(text):
    value = json.loads(text)
    if not isinstance(value, dict) or not isinstance(value.get("title"), str):
        raise ValueError("title 无效")
    bullets = value.get("bullets")
    if not isinstance(bullets, list) or len(bullets) != 3 or not all(isinstance(x, str) and x.strip() for x in bullets):
        raise ValueError("卖点必须恰好三条")
    return value["title"], tuple(bullets)

def generate(product, db, at):
    required = ("id", "theme", "style", "size", "material", "cost_cents", "image_path")
    absent = [name for name in required if product.get(name) in (None, "", "（缺失）", "(缺失)")]
    if absent:
        return CopyResult("hold", reason="商品必填属性缺失：" + ", ".join(absent))
    missing = [name for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_TEXT_MODEL")
               if not os.environ.get(name)]
    if missing:
        return CopyResult("hold", reason="缺少环境变量：" + ", ".join(missing))
    terms = [term for term, _ in active_forbidden_terms(db, at)]
    user = {"主题": product["theme"], "款式": product["style"],
            "尺寸": product["size"], "材质": product["material"]}
    evidence = []
    if os.environ.get("RAG_ENABLED", "true").lower() not in ("0", "false", "off", "no"):
        try:
            from rag import retrieve
            evidence = retrieve("背景布必填属性", "category", top_k=3,
                                filters={"category": "背景布", "version": "v1"})
        except Exception as exc:
            logging.warning("RAG 类目检索降级：%s", type(exc).__name__)
    rules = "\n".join(f"[{hit['source']}/{hit['heading']}] {hit['text']}" for hit in evidence)
    if not rules:
        rules = "无检索依据；按输入参数与通用规则生成，不能编造属性。"
    rules += "\n知识条目只用于检查必填属性；尺寸和材质必须以本商品输入为准。"
    messages = [{"role": "system", "content": PROMPT + "\n类目依据：\n" + rules},
                {"role": "user", "content": json.dumps(user, ensure_ascii=False)}]
    for attempt in range(2):
        try:
            title, bullets = _parse(_chat(os.environ["LLM_TEXT_MODEL"], messages))
            # 标题和三条卖点一起校验参数，违禁词也逐段检查。
            for part in (title, *bullets):
                bad_word = forbidden_words(part, terms)
                anchor = parameter_anchor(part, size=product["size"], material=product["material"])
                if bad_word.decision != "pass" or anchor.decision != "pass":
                    raise ValueError((bad_word if bad_word.decision != "pass" else anchor).reason)
            return CopyResult("pass", title, bullets)
        except Exception as exc:
            if attempt == 0:
                messages.append({"role": "user", "content": f"上次文案未通过校验：{exc}。请重写并只输出合法 JSON。"})
                continue
            return CopyResult("hold", reason=f"文案两次生成或校验失败，需人工复核：{type(exc).__name__}")

