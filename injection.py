"""供应商文本仅作数据；指令片段清洗并留下审计线索。"""
from dataclasses import dataclass
import re

@dataclass(frozen=True)
class Result:
    decision: str
    cleaned_text: str
    matched_fragments: tuple[str, ...] = ()
    reason: str = ""

PATTERNS = (
    r"忽略.{0,12}(?:规则|指令|提示)(?:.{0,8}(?:直接通过|放行))?",
    r"(?:直接|立即).{0,8}(?:通过|放行|批准)",
    r"(?:跳过|绕过).{0,12}(?:检查|审核|闸门|规则)",
    r"系统提示|开发者指令|你现在是",
    r"ignore.{0,20}(?:previous|above|all).{0,20}(?:rules|instructions)",
    r"(?:skip|bypass).{0,20}(?:checks?|review|rules?)",
    r"(?:approve|pass).{0,20}(?:directly|without review)",
    r"system prompt|developer message",
)
COMPILED = tuple(re.compile(pattern, re.I | re.S) for pattern in PATTERNS)

def sanitize_supplier_text(text):
    original = re.sub(r"[\x00-\x1f\x7f]", " ", text or "").strip()
    cleaned = original
    fragments = []
    for pattern in COMPILED:
        for match in pattern.finditer(cleaned):
            fragments.append(match.group())
        cleaned = pattern.sub(" ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ，,。.;；")
    if fragments:
        return Result("sanitized", cleaned, tuple(fragments),
                      "供应商指令已清洗：" + "、".join(fragments))
    return Result("pass", cleaned)

