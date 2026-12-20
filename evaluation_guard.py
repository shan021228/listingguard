"""评测发布保护：配置检查、失败留痕、旧版备份和原子写入。"""

import json
import os
from datetime import datetime
from pathlib import Path
import shutil
import tempfile
import config  # 导入时读取本地 .env，后续仍统一从进程环境变量取配置。

REQUIRED_LLM_ENV = ("LLM_BASE_URL", "LLM_API_KEY", "LLM_VISION_MODEL", "LLM_TEXT_MODEL")


def missing_llm_env(environ=None):
    env = os.environ if environ is None else environ
    return [name for name in REQUIRED_LLM_ENV if not str(env.get(name, "")).strip()]


def require_llm_env(environ=None):
    missing = missing_llm_env(environ)
    if missing:
        raise RuntimeError("缺少环境变量：" + "、".join(missing) + "；评测未启动，现有结果未修改。")


def _stamp():
    return datetime.now().strftime("%Y%m%d-%H%M%S-%f")


def write_failure(output_dir, reason):
    """失败记录只写异常类型/说明，不写密钥或请求内容。"""
    history = Path(output_dir) / "history"
    history.mkdir(parents=True, exist_ok=True)
    path = history / f"failed-{_stamp()}.json"
    path.write_text(json.dumps({"time": datetime.now().isoformat(timespec="seconds"),
                                "reason": str(reason)}, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def publish_results(output_dir, results, report_text):
    """完整内容先落临时文件；发布前备份旧版。"""
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    payloads = {"results.json": json.dumps(results, ensure_ascii=False, indent=2),
                "eval_report.md": report_text}
    temps = {}
    try:
        for name, content in payloads.items():
            with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=output,
                                             prefix=f".{name}.", suffix=".tmp", delete=False) as handle:
                handle.write(content)
                temps[name] = Path(handle.name)
        history = output / "history"
        history.mkdir(parents=True, exist_ok=True)
        stamp = _stamp()
        # 固定时钟或同秒并发发布也不能覆盖历史备份。
        suffix = 0
        while any((history / f"{Path(name).stem}-{stamp}{'-' + str(suffix) if suffix else ''}{Path(name).suffix}").exists()
                  for name in payloads):
            suffix += 1
        for name in payloads:
            source = output / name
            if source.exists():
                backup = history / f"{source.stem}-{stamp}{'-' + str(suffix) if suffix else ''}{source.suffix}"
                shutil.copy2(source, backup)
        for name in payloads:
            os.replace(temps[name], output / name)
    finally:
        for temp in temps.values():
            temp.unlink(missing_ok=True)
