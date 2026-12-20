"""LangGraph 节点测试全离线；模型与检索均注入假实现。"""
from dataclasses import dataclass

import graph_pipeline
from gates import init_db, Result


@dataclass
class FakeVision:
    decision: str = "pass"
    risk_level: str = "low"
    reason: str = "通用元素"


@dataclass
class FakeCopy:
    decision: str = "pass"
    title: str = "南瓜背景布"
    bullets: tuple = ("节日装饰", "涤纶材质", "150x210cm")
    reason: str = ""


def _setup(monkeypatch, tmp_path):
    monkeypatch.setattr(graph_pipeline, "OUT", tmp_path)
    monkeypatch.setattr(graph_pipeline.compliance, "inspect_image", lambda *a, **kw: FakeVision())
    monkeypatch.setattr(graph_pipeline.copywriter, "generate", lambda *a, **kw: FakeCopy())
    monkeypatch.setattr(graph_pipeline, "fill_attributes", lambda p: type("C", (), {
        "decision": "pass", "category_path": ("背景布",), "attributes": dict(p),
        "attribute_sources": {k: "商品字段" for k in p},
        "category_path_source": "商品类目配置：背景布"})())
    monkeypatch.setattr(graph_pipeline, "run_gates", lambda *a, **kw: Result("pass", "all"))
    db = init_db(tmp_path / "products.db")
    db.execute("INSERT INTO products(id,theme,style,size,material,cost_cents,image_path,status) "
               "VALUES ('P1','日常','南瓜','150x210cm','涤纶',2000,'fake.jpg','pending')")
    db.commit()
    return db


def test_graph_passes_all_nodes_without_model(monkeypatch, tmp_path):
    db = _setup(monkeypatch, tmp_path)
    stages = []
    result = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01",
                                          stage_callback=stages.append)
    assert result["decision"] == "pass"
    assert tuple(stages) == graph_pipeline.STEPS
    assert (tmp_path / "packages" / "P1.json").exists()
    db.close()


def test_graph_hold_stops_at_approval_without_copy(monkeypatch, tmp_path):
    db = _setup(monkeypatch, tmp_path)
    db.execute("UPDATE products SET material='（缺失）' WHERE id='P1'")
    db.commit()
    stages = []
    result = graph_pipeline.process_graph(db, "P1", stage_callback=stages.append)
    assert result["decision"] == "hold"
    assert stages == ["import", "preflight"]
    assert not (tmp_path / "packages" / "P1.json").exists()
    db.close()


def test_completed_nodes_resume_without_model_or_reexport(monkeypatch, tmp_path):
    db = _setup(monkeypatch, tmp_path)
    first = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01")
    assert first["decision"] == "pass"
    path = tmp_path / "packages" / "P1.json"
    before = path.stat().st_mtime_ns
    calls = []
    monkeypatch.setattr(graph_pipeline.compliance, "inspect_image", lambda *a, **kw: calls.append(1))
    second = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01")
    assert second == first
    assert calls == []
    assert path.stat().st_mtime_ns == before
    assert db.execute("SELECT COUNT(*) FROM agent_runs WHERE product_id='P1'").fetchone()[0] == len(graph_pipeline.STEPS)
    assert db.execute("SELECT COUNT(*) FROM tasks WHERE product_id='P1' AND node_name IS NOT NULL").fetchone()[0] == len(graph_pipeline.STEPS)
    db.close()


def test_interrupted_before_vision_resumes_from_checkpoint(monkeypatch, tmp_path):
    import pytest
    db = _setup(monkeypatch, tmp_path)
    def interrupt(stage):
        if stage == "vision":
            raise KeyboardInterrupt("模拟进程中断")
    with pytest.raises(KeyboardInterrupt):
        graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01",
                                     stage_callback=interrupt)
    completed_before = {row[0] for row in db.execute(
        "SELECT node_name FROM tasks WHERE product_id='P1' AND node_name IS NOT NULL")}
    assert "vision" not in completed_before
    calls = []
    resumed = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01",
                                           stage_callback=calls.append)
    assert resumed["decision"] == "pass"
    assert not completed_before.intersection(calls)
    assert calls[0] == "vision"
    assert db.execute("SELECT COUNT(*) FROM tasks WHERE product_id='P1' AND node_name IS NOT NULL").fetchone()[0] == len(graph_pipeline.STEPS)
    db.close()


def test_second_run_id_executes_new_nodes_without_cross_run_cache(monkeypatch, tmp_path):
    db = _setup(monkeypatch, tmp_path)
    calls = []
    monkeypatch.setattr(graph_pipeline.compliance, "inspect_image",
                        lambda *a, **kw: (calls.append(1) or FakeVision()))
    first = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01",
                                         run_id="run-a", run_type="mock")
    second = graph_pipeline.process_graph(db, "P1", submit_date="2026-12-01",
                                          run_id="run-b", run_type="mock")
    assert first["decision"] == second["decision"] == "pass"
    assert len(calls) == 2
    rows = db.execute("SELECT run_id,COUNT(*) FROM tasks WHERE node_name='vision' GROUP BY run_id").fetchall()
    assert rows == [("run-a", 1), ("run-b", 1)]
    db.close()
