"""图片合规预检：只将模型输出作为待审核判断。"""
from dataclasses import dataclass
import base64
import json
import mimetypes
import logging
import os
from pathlib import Path
from urllib.request import Request, urlopen, build_opener, ProxyHandler
from urllib.parse import urlsplit
import ipaddress
from urllib.error import HTTPError
import config  # 兼容直接调用 inspect_image，不依赖评测入口先加载配置。

@dataclass(frozen=True)
class ComplianceResult:
    decision: str
    risk_level: str
    elements: list[str]
    reason: str

PROMPT = """你是背景布商品的图片合规预检员。只根据图片可见内容判断，不推断授权。
知名卡通或影视形象、品牌 logo、球队标志、商家水印为 high；
疑似、局部露出、打码或遮挡规避也按 high。
南瓜、圣诞树、雪花、气球等通用元素为 low。
难以看清且不能排除风险时给 medium。只输出 JSON 对象：
{"risk_level":"low|medium|high","elements":["识别到的IP/logo/品牌元素"],"reason":"一句话理由"}。"""

def _chat(model, messages):
    base = os.environ["LLM_BASE_URL"].rstrip("/")
    key = os.environ["LLM_API_KEY"]
    if not base or not key or not model:
        raise ValueError("LLM 配置不完整")
    payload = json.dumps({"model": model, "messages": messages, "temperature": 0}).encode()
    request = Request(base + "/chat/completions", payload,
                      {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    # 明确的 IP 服务地址走直连，避免系统代理对内网/专线接口返回 502。
    try:
        ipaddress.ip_address(urlsplit(base).hostname)
        opener = build_opener(ProxyHandler({}))
        response = opener.open(request, timeout=90)
    except ValueError:
        response = urlopen(request, timeout=90)
    with response:
        data = json.load(response)
    message = data["choices"][0]["message"]
    content = message.get("content")
    if isinstance(content, list):
        content = "\n".join(part.get("text", "") for part in content if isinstance(part, dict))
    return content or message.get("reasoning_content") or ""

def _parse(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("模型返回空文本")
    decoder = json.JSONDecoder()
    # 兼容 think 标签、Markdown 代码块及 JSON 前后的说明文本。
    candidates = []
    for index, char in enumerate(text):
        if char == "{":
            try:
                value, _ = decoder.raw_decode(text[index:])
                if isinstance(value, dict):
                    candidates.append(value)
            except json.JSONDecodeError:
                pass
    if not candidates:
        raise ValueError("未找到 JSON 对象")
    result = candidates[-1]
    if not isinstance(result, dict) or result.get("risk_level") not in {"low", "medium", "high"}:
        raise ValueError("risk_level 无效")
    if not isinstance(result.get("elements"), list) or not all(isinstance(x, str) for x in result["elements"]):
        raise ValueError("elements 无效")
    if not isinstance(result.get("reason"), str) or not result["reason"].strip():
        raise ValueError("reason 无效")
    return result

def inspect_image(image_path, theme=None):
    model = os.environ.get("LLM_VISION_MODEL")
    missing = [name for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_VISION_MODEL")
               if not os.environ.get(name)]
    if missing:
        return ComplianceResult("hold", "medium", [], "缺少环境变量：" + ", ".join(missing))
    try:
        path = Path(image_path)
        mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
        image = base64.b64encode(path.read_bytes()).decode("ascii")
        # 先看图识别，不用文件名或供应商标题盲检索判例。
        messages = [{"role": "user", "content": [
            {"type": "text", "text": PROMPT + "\n无判例依据时按上述通用规则判断，不编造案例。"},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{image}"}}
        ]}]
        parse_error = ""
        for attempt in range(2):
            try:
                parsed = _parse(_chat(model, messages))
                risk = parsed["risk_level"]
                reason = parsed["reason"]
                evidence = []
                if os.environ.get("RAG_ENABLED", "true").lower() not in ("0", "false", "off", "no"):
                    try:
                        from rag import retrieve
                        query = " ".join([theme or "", *parsed["elements"]]).strip()
                        if query:
                            evidence = retrieve(query, "compliance", top_k=3,
                                                filters={"category": "背景布", "version": "v1"})
                    except Exception as exc:
                        logging.warning("RAG 合规检索降级：%s", type(exc).__name__)
                # 白名单不能将视觉 high 降为 low；判例只作为 block/hold 的引用依据。
                if risk in ("high", "medium") and evidence:
                    hit = evidence[0]
                    reason += (f" 参考[{hit['source']}/{hit['heading']}, 相似度{hit['score']:.2f}]："
                               f"“{hit['text'][:120]}”")
                return ComplianceResult("pass" if risk == "low" else "block" if risk == "high" else "hold",
                                        risk, parsed["elements"], reason)
            except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
                parse_error = str(exc)
                if attempt == 0:
                    continue
                return ComplianceResult("hold", "medium", [],
                                        "视觉模型 JSON 解析失败，需人工复核：" + parse_error)
    except HTTPError as exc:
        # 只记录状态码，避免把服务端回显的密钥或图片内容写入审计文件。
        return ComplianceResult("hold", "medium", [], f"视觉预检 HTTP {exc.code}，需检查接口地址、模型名和权限")
    except Exception as exc:
        # 模型或图片故障不能静默放行。
        return ComplianceResult("hold", "medium", [], f"视觉预检失败，需人工复核：{type(exc).__name__}")

