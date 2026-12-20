"""本地 .env 装载不依赖网络或真实模型密钥。"""
import pytest

from config import load_local_env
from evaluation_guard import missing_llm_env


def test_dotenv_reads_quoted_values_and_keeps_existing_environment(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text('LLM_BASE_URL="http://example.test/v1"\n'
                        'LLM_API_KEY="abc#123"\n'
                        'LLM_VISION_MODEL=vision\nLLM_TEXT_MODEL=text\n', encoding="utf-8")
    target = {"LLM_BASE_URL": "http://existing.test/v1"}
    loaded = load_local_env(env_file, target)
    assert loaded == ("LLM_API_KEY", "LLM_VISION_MODEL", "LLM_TEXT_MODEL")
    assert target["LLM_BASE_URL"] == "http://existing.test/v1"
    assert target["LLM_API_KEY"] == "abc#123"
    assert missing_llm_env(target) == []


def test_blank_dotenv_does_not_bypass_missing_config_guard(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text("LLM_BASE_URL=\nLLM_API_KEY=\nLLM_VISION_MODEL=\nLLM_TEXT_MODEL=\n",
                        encoding="utf-8")
    target = {}
    assert load_local_env(env_file, target) == ()
    assert missing_llm_env(target) == ["LLM_BASE_URL", "LLM_API_KEY",
                                       "LLM_VISION_MODEL", "LLM_TEXT_MODEL"]


def test_dotenv_rejects_unknown_key_without_exposing_value(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text("UNEXPECTED=secret-value", encoding="utf-8")
    with pytest.raises(ValueError, match="未知变量 UNEXPECTED") as error:
        load_local_env(env_file, {})
    assert "secret-value" not in str(error.value)
