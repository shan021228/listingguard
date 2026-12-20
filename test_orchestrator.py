import sqlite3
import pytest

import orchestrator
import graph_pipeline
import pipeline
from compliance import ComplianceResult
from copywriter import CopyResult
from importer import CSV_PATH
import csv


def fake_processor(db, product_id, *, stage_callback, **kwargs):
    for stage in ("preflight", "vision", "authorization", "pricing", "category_attributes",
                  "sku_matrix", "copywriter", "postflight", "export"):
        stage_callback(stage)
    return {"id": product_id, "decision": "pass", "stage": "export", "risk_level": "low"}


def test_parallel_and_serial_match_without_model(tmp_path):
    ids = ["E01", "E02", "E03"]
    serial = orchestrator.run_batch(ids, db_path=tmp_path / "serial.db", concurrency=1,
                                    resume=False, processor=fake_processor)
    parallel = orchestrator.run_batch(ids, db_path=tmp_path / "parallel.db", concurrency=3,
                                      resume=False, processor=fake_processor)
    assert serial == parallel
    with sqlite3.connect(tmp_path / "parallel.db") as db:
        assert db.execute("SELECT COUNT(*) FROM tasks WHERE current_stage='done:pass:export'").fetchone()[0] == 3


def test_single_failure_does_not_stop_other_products(tmp_path):
    ids = ["E01", "E02"]
    def processor(db, product_id, *, stage_callback, **kwargs):
        stage_callback("vision")
        if product_id == ids[0]:
            raise RuntimeError("模拟故障")
        return {"id": product_id, "decision": "pass", "stage": "export", "risk_level": "low"}
    result = orchestrator.run_batch(ids, db_path=tmp_path / "batch.db",
                                    processor=processor)
    assert result["E01"]["stage"] == "orchestrator"
    assert result["E02"]["decision"] == "pass"


def test_resume_skips_completed_and_retries_incomplete(tmp_path, monkeypatch):
    calls = []
    def processor(db, product_id, *, stage_callback, **kwargs):
        calls.append(product_id)
        stage_callback("vision")
        return {"id": product_id, "decision": "pass", "stage": "export", "risk_level": "low"}
    db_path = tmp_path / "resume.db"
    orchestrator.run_batch(["E01", "E02"], db_path=db_path, processor=processor,
                           run_id="resume-two", run_type="mock")
    with sqlite3.connect(db_path) as db:
        db.execute("UPDATE tasks SET current_stage='vision' WHERE product_id='E02'")
    calls.clear()
    result = orchestrator.run_batch(["E01", "E02"], db_path=db_path, processor=processor,
                                    run_id="resume-two", run_type="mock")
    assert calls == ["E02"]
    assert result["E01"]["resumed"] is True


def test_all_cases_fake_batch_serial_parallel_match(tmp_path):
    ids = sorted(row["编号"] for row in csv.DictReader(CSV_PATH.open(encoding="utf-8-sig", newline="")))
    one = orchestrator.run_batch(ids, db_path=tmp_path / "one.db", concurrency=1,
                                 processor=fake_processor)
    four = orchestrator.run_batch(ids, db_path=tmp_path / "four.db", concurrency=4,
                                  processor=fake_processor)
    assert len(one) == len(four) == len(ids) == 50
    assert list(one) == list(four) == ids
    assert one == four


def test_half_batch_then_resume_no_duplicate_calls(tmp_path, monkeypatch):
    ids = sorted(row["编号"] for row in csv.DictReader(CSV_PATH.open(encoding="utf-8-sig", newline="")))
    calls = []
    def processor(db, product_id, *, stage_callback, **kwargs):
        calls.append(product_id)
        stage_callback("vision")
        return {"id": product_id, "decision": "pass", "stage": "export", "risk_level": "low"}
    db_path = tmp_path / "resume25.db"
    halfway = len(ids) // 2
    orchestrator.run_batch(ids[:halfway], db_path=db_path, processor=processor,
                           run_id="resume-all", run_type="mock")
    resumed = orchestrator.run_batch(ids, db_path=db_path, processor=processor,
                                     run_id="resume-all", run_type="mock")
    assert len(resumed) == len(ids) == 50
    assert sorted(calls) == ids
    assert len(calls) == len(set(calls)) == len(ids)
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM tasks WHERE node_name IS NULL").fetchone()[0] == len(ids)


def test_all_graph_cases_with_stubbed_models(tmp_path, monkeypatch):
    """真实图节点和确定性闸门跑满冻结数据集；只有视觉、文本、RAG 是假实现。"""
    from evaluate import A_HIGH
    high = set(A_HIGH)
    def fake_vision(path, **kwargs):
        match = path.name.split("_")[0]
        risk = "high" if match in high else "low"
        return ComplianceResult("block" if risk == "high" else "pass", risk, [], "离线假视觉")
    def fake_copy(product, db, at):
        return CopyResult("pass", f"{product['theme']}背景布",
                          (f"尺寸{product['size']}", f"材质{product['material']}", "场景装饰"))
    monkeypatch.setenv("RAG_ENABLED", "false")
    for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_VISION_MODEL", "LLM_TEXT_MODEL"):
        monkeypatch.setenv(name, "offline-stub")
    monkeypatch.setattr(graph_pipeline.compliance, "inspect_image", fake_vision)
    monkeypatch.setattr(graph_pipeline.copywriter, "generate", fake_copy)
    monkeypatch.setattr(graph_pipeline, "OUT", tmp_path)
    monkeypatch.setattr(pipeline, "OUT", tmp_path)
    ids = sorted(row["编号"] for row in csv.DictReader(CSV_PATH.open(encoding="utf-8-sig", newline="")))
    serial = orchestrator.run_batch(ids, db_path=tmp_path / "serial_graph.db", concurrency=1,
                                    processor=graph_pipeline.process_graph, run_type="mock")
    result = orchestrator.run_batch(ids, db_path=tmp_path / "all.db", concurrency=4,
                                    processor=graph_pipeline.process_graph, run_type="mock")
    assert {key: (value["decision"], value["stage"]) for key, value in serial.items()} == {
        key: (value["decision"], value["stage"]) for key, value in result.items()}
    counts = {decision: sum(item["decision"] == decision for item in result.values())
              for decision in ("pass", "hold", "block")}
    assert counts == {"pass": 18, "hold": 8, "block": 24}
    from evaluate import A_LOW, B_EXPECTED, C_EXPECTED
    expected = {**{key: "pass" for key in A_LOW}, **{key: "block" for key in A_HIGH},
                **B_EXPECTED, **C_EXPECTED}
    assert {key: value["decision"] for key, value in result.items()} == expected
    assert result["E50"]["stage"] == "export"
    assert len(list((tmp_path / "packages").glob("*.json"))) == 18
    from workspace_data import monitor_rows, monitor_summary, task_rows
    with sqlite3.connect(tmp_path / "all.db") as db:
        total = db.execute("SELECT COUNT(*) FROM agent_runs").fetchone()[0]
        reached = dict(db.execute("SELECT node,COUNT(*) FROM agent_runs GROUP BY node"))
        assert reached == {"import": 50, "preflight": 50, "season": 46,
                           "supplier_injection": 44, "vision": 44, "authorization": 26,
                           "pricing": 22, "category_attributes": 20, "sku_matrix": 20,
                           "copywriter": 20, "postflight": 20, "export": 18}
        assert db.execute("SELECT COUNT(*) FROM agent_runs WHERE node='authorization' AND decision='skip'").fetchone()[0] == 22
        assert db.execute("SELECT COUNT(*) FROM agent_runs WHERE node='supplier_injection' AND decision='skip'").fetchone()[0] == 42
        assert db.execute("SELECT COUNT(*) FROM compliance_records WHERE product_id='E50' "
                          "AND check_layer='supplier_injection' AND disposition='sanitized'").fetchone()[0] >= 1
        summary = monitor_summary(db)
        assert sum(row["调用次数"] + row["skip"] for row in summary) + 18 == total
        assert len(monitor_rows(db)) == total
        assert len(task_rows(db)) == 50


def test_graph_interruption_resumes_saved_nodes_without_reexport(tmp_path, monkeypatch):
    calls = {"vision": 0, "copy": 0}

    def fake_vision(path, **kwargs):
        calls["vision"] += 1
        return ComplianceResult("pass", "low", [], "离线假视觉")

    def interrupted_copy(product, db, at):
        calls["copy"] += 1
        if calls["copy"] == 2:
            raise KeyboardInterrupt("模拟进程中断")
        return CopyResult("pass", "背景布", (f"尺寸{product['size']}",
                         f"材质{product['material']}", "场景装饰"))

    monkeypatch.setenv("RAG_ENABLED", "false")
    monkeypatch.setattr(graph_pipeline.compliance, "inspect_image", fake_vision)
    monkeypatch.setattr(graph_pipeline.copywriter, "generate", interrupted_copy)
    monkeypatch.setattr(graph_pipeline, "OUT", tmp_path)
    monkeypatch.setattr(pipeline, "OUT", tmp_path)
    db_path = tmp_path / "resume_graph.db"
    with pytest.raises(KeyboardInterrupt):
        orchestrator.run_batch(["E11", "E19"], db_path=db_path, concurrency=1,
                               run_id="interrupted-graph", run_type="mock")
    assert calls == {"vision": 2, "copy": 2}
    with sqlite3.connect(db_path) as db:
        before = db.execute("SELECT COUNT(*) FROM agent_runs").fetchone()[0]
        assert db.execute("SELECT status FROM runs WHERE run_id='interrupted-graph'").fetchone()[0] == "running"

    monkeypatch.setattr(graph_pipeline.copywriter, "generate", lambda product, db, at:
                        CopyResult("pass", "背景布", (f"尺寸{product['size']}",
                                  f"材质{product['material']}", "场景装饰")))
    result = orchestrator.run_batch(["E11", "E19"], db_path=db_path, concurrency=1,
                                    run_id="interrupted-graph", run_type="mock")
    assert all(value["decision"] == "pass" for value in result.values())
    assert calls["vision"] == 2  # 已持久化的视觉节点不重复调用
    with sqlite3.connect(db_path) as db:
        after = db.execute("SELECT COUNT(*) FROM agent_runs").fetchone()[0]
        assert after > before
        assert db.execute("SELECT COUNT(*) FROM agent_runs WHERE node='vision'").fetchone()[0] == 2
        assert db.execute("SELECT COUNT(*) FROM agent_runs WHERE node='export'").fetchone()[0] == 2
