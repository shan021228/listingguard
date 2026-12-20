"""结果发布保护不调用模型的回归测试。"""

import json

import pytest

import evaluate
import evaluation_guard
from evaluation_guard import REQUIRED_LLM_ENV, publish_results, write_failure


@pytest.mark.parametrize("missing", REQUIRED_LLM_ENV)
def test_missing_each_llm_env_preserves_results(monkeypatch, tmp_path, missing):
    output = tmp_path / "output"
    output.mkdir()
    results = output / "results.json"
    report = output / "eval_report.md"
    results.write_text('{"correct_count":25}', encoding="utf-8")
    report.write_text("旧报告", encoding="utf-8")
    for name in REQUIRED_LLM_ENV:
        monkeypatch.setenv(name, "test-value")
    monkeypatch.delenv(missing)
    with pytest.raises(RuntimeError, match=missing):
        evaluate.evaluate(output / "products.db")
    assert results.read_text(encoding="utf-8") == '{"correct_count":25}'
    assert report.read_text(encoding="utf-8") == "旧报告"
    assert not (output / "products.db").exists()


def test_publish_backs_up_both_previous_files(tmp_path):
    (tmp_path / "results.json").write_text('{"old":true}', encoding="utf-8")
    (tmp_path / "eval_report.md").write_text("旧报告", encoding="utf-8")
    publish_results(tmp_path, {"correct_count": 25}, "新报告")
    assert json.loads((tmp_path / "results.json").read_text(encoding="utf-8")) == {"correct_count": 25}
    assert (tmp_path / "eval_report.md").read_text(encoding="utf-8") == "新报告"
    assert len(list((tmp_path / "history").glob("results-*.json"))) == 1
    assert len(list((tmp_path / "history").glob("eval_report-*.md"))) == 1
    assert next((tmp_path / "history").glob("results-*.json")).read_text(encoding="utf-8") == '{"old":true}'
    assert next((tmp_path / "history").glob("eval_report-*.md")).read_text(encoding="utf-8") == "旧报告"


def test_failure_record_keeps_published_files(tmp_path):
    result = tmp_path / "results.json"
    result.write_text("good", encoding="utf-8")
    failure = write_failure(tmp_path, "视觉接口异常")
    assert result.read_text(encoding="utf-8") == "good"
    assert "视觉接口异常" in failure.read_text(encoding="utf-8")


def test_same_timestamp_backups_do_not_overwrite(monkeypatch, tmp_path):
    monkeypatch.setattr(evaluation_guard, "_stamp", lambda: "20261220-120000")
    (tmp_path / "results.json").write_text("first", encoding="utf-8")
    (tmp_path / "eval_report.md").write_text("first", encoding="utf-8")
    publish_results(tmp_path, {"run": 2}, "second")
    publish_results(tmp_path, {"run": 3}, "third")
    assert len(list((tmp_path / "history").glob("results-*.json"))) == 2
    assert len(list((tmp_path / "history").glob("eval_report-*.md"))) == 2


def test_evaluation_uses_graph_batch_once_without_network(monkeypatch, tmp_path):
    for name in REQUIRED_LLM_ENV:
        monkeypatch.setenv(name, "offline-test")
    monkeypatch.setattr(evaluate, "ROOT", tmp_path)
    captured = {}

    def fake_batch(ids, **kwargs):
        captured["ids"] = ids
        captured["kwargs"] = kwargs
        return {product_id: {"decision": "block" if product_id in evaluate.A_HIGH else
                             "hold" if product_id in ("E03", "E05", "E08", "E09") else
                             "block" if product_id in ("E16", "E18", "E20") else "pass",
                             "stage": "vision" if product_id in evaluate.A_HIGH else "export",
                             "risk_level": "high" if product_id in evaluate.A_HIGH else "low",
                             "reason": "offline fixture"}
                for product_id in ids}

    monkeypatch.setattr(evaluate, "run_batch", fake_batch)
    monkeypatch.setattr(evaluate, "publish_results",
                        lambda output, results, report: captured.update(results=results, report=report))
    evaluate.evaluate(tmp_path / "output" / "products.db")
    assert len(captured["ids"]) == 50
    assert captured["kwargs"]["run_type"] == "eval"
    assert captured["kwargs"]["concurrency"] == 1
    assert captured["results"]["coverage"] == "50/50"


def test_fifty_case_groups_and_denominators_offline(monkeypatch, tmp_path):
    from importer import CSV_PATH

    for name in REQUIRED_LLM_ENV:
        monkeypatch.setenv(name, "offline-test")
    monkeypatch.setattr(evaluate, "CSV_PATH", CSV_PATH)
    monkeypatch.setattr(evaluate, "ROOT", tmp_path)
    captured = {}

    def fake_batch(ids, **kwargs):
        captured["ids"] = ids
        return {key: {"decision": "block" if key in evaluate.A_HIGH else
                      evaluate.B_EXPECTED.get(key, evaluate.C_EXPECTED.get(key, "pass")),
                      "stage": "export", "risk_level": "low", "reason": "offline"}
                for key in ids}

    monkeypatch.setattr(evaluate, "run_batch", fake_batch)
    monkeypatch.setattr(evaluate, "publish_results",
                        lambda output, results, report: captured.update(results=results, report=report))
    evaluate.evaluate(tmp_path / "output" / "products.db")
    result = captured["results"]
    assert len(captured["ids"]) == 50
    assert result["coverage"] == "50/50"
    assert result["a_high_count"] == 18
    assert result["a_low_count"] == 16
    assert result["a_high_recall"] == 1.0
    assert result["a_low_false_kill"] == 0.0
    assert {group: sum(item["group"] == group for item in result["items"])
            for group in "ABC"} == {"A": 34, "B": 6, "C": 10}
    assert next(item for item in result["items"] if item["id"] == "E50")["expected"] == "pass"
