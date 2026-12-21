import { useState } from "react";
import { ProductMiniGrid } from "../components/ProductMiniGrid";
import type { BootstrapData, DemoApprovalRecord, IntakeTask, ProductItem } from "../types";

export function LibraryPage({
  items,
  initialFilter,
}: {
  items: ProductItem[];
  initialFilter: "all" | "pass" | "block" | "hold";
}) {
  const [filter, setFilter] = useState<"all" | "pass" | "block" | "hold">(initialFilter);
  const [detail, setDetail] = useState<ProductItem | null>(null);
  const visible = items.filter((i) => filter === "all" || i.decision === filter);

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>商品库</h1>
        <div className="pill-row">
          {(["all", "pass", "block", "hold"] as const).map((k) => (
            <button key={k} className={`pick-chip${filter === k ? " active" : ""}`} onClick={() => setFilter(k)}>
              {k === "all" ? `全部 ${items.length}` : k === "pass" ? "已导出" : k === "block" ? "已拦截" : "待人工"}
            </button>
          ))}
        </div>
      </div>
      <div className="prod-grid">
        {visible.map((it) => (
          <div key={it.id} className={`prod-card ${it.decision}`} onClick={() => setDetail(it)} style={{ cursor: "pointer" }}>
            <img src={`/demo_images/${it.image_file}`} alt={it.id} />
            <div className="pill-row" style={{ justifyContent: "space-between", marginTop: 8 }}>
              <b style={{ fontFamily: "var(--num)" }}>{it.id}</b>
              <span className={`badge ${it.decision === "pass" ? "g" : it.decision === "block" ? "r" : "a"}`}>
                {it.decision === "pass" ? "已导出" : it.decision === "block" ? "已拦截" : "待人工"}
              </span>
            </div>
            <div style={{ fontSize: 13, color: "var(--sub)", marginTop: 4 }}>{it.theme} · {it.style}</div>
          </div>
        ))}
      </div>
      {detail && (
        <div className="scrim" onClick={() => setDetail(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{detail.id} · {detail.theme}</h2>
              <button className="btn ghost" onClick={() => setDetail(null)}>✕</button>
            </div>
            <img src={`/demo_images/${detail.image_file}`} alt={detail.id} style={{ width: "100%", maxHeight: 280, objectFit: "contain", background: "#f6f4fc", borderRadius: 16, marginTop: 12 }} />
            <p style={{ color: "var(--sub)", lineHeight: 1.65 }}><b>处置原因：</b>{detail.reason || "通过检查，已生成商品包。"}</p>
            {detail.package?.title && <p><b>生成标题：</b>{detail.package.title}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function TasksPage({
  dbTasks,
  intakeTasks,
  onAdvance,
}: {
  dbTasks: BootstrapData["tasks"];
  intakeTasks: IntakeTask[];
  onAdvance: (id: string) => void;
}) {
  return (
    <div className="fade-in">
      <h1 className="page-title">上架任务</h1>
      {intakeTasks.length > 0 && (
        <div className="glass" style={{ padding: 20, marginBottom: 16 }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>新任务（{intakeTasks.length} 条）</h2>
          <div style={{ display: "grid", gap: 8 }}>
            {intakeTasks.map((t) => (
              <div key={t.id} className="todo-row">
                <div style={{ flex: 1 }}>
                  <b>{t.id} · {t.title}</b>{" "}
                  <span className="badge n">{t.source}</span>{" "}
                  <span className="badge b">{t.stores.length === 6 ? "全部6店" : t.stores.join("、")}</span>
                  <div style={{ fontSize: 12.5, color: "var(--sub)", marginTop: 2 }}>{t.note} · {t.created_at}</div>
                </div>
                <span className={`badge ${t.stage === "已导出" ? "g" : "a"}`}>{t.stage}</span>
                <button className="btn primary" disabled={t.stage === "已导出"} onClick={() => onAdvance(t.id)}>
                  {t.stage === "已导出" ? "已完成" : "推进阶段"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="glass" style={{ padding: 20, overflowX: "auto" }}>
        <table className="data-table">
          <thead><tr><th>编号</th><th>主题</th><th>当前阶段</th><th>风险</th><th>创建时间</th></tr></thead>
          <tbody>
            {dbTasks.map((t) => (
              <tr key={t.id}>
                <td style={{ fontFamily: "var(--num)", fontWeight: 700 }}>{t.id}</td>
                <td>{t.theme}</td>
                <td>{t.stage_label}</td>
                <td>{t.risk_badge}</td>
                <td style={{ color: "var(--sub)", fontSize: 12.5 }}>{t.created_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ApprovalPage({
  items,
  counts,
  records,
  onApprove,
  onReset,
}: {
  items: ProductItem[];
  counts: { exported: number; blocked: number; held: number };
  records: DemoApprovalRecord[];
  onApprove: (id: string, result: "通过" | "驳回") => void;
  onReset: () => void;
}) {
  const [tab, setTab] = useState<"hold" | "pass" | "block">("hold");
  const held = items.filter((i) => i.decision === "hold");
  const exported = items.filter((i) => i.decision === "pass");
  const blocked = items.filter((i) => i.decision === "block");
  const list = tab === "hold" ? held : tab === "pass" ? exported : blocked;
  const tabTitle =
    tab === "hold"
      ? `待人工审批（${held.length} 款）`
      : tab === "pass"
      ? `已通过 / 已导出（${exported.length} 款）`
      : `已拦截 · 仅查看（${blocked.length} 款）`;

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>审批中心</h1>
        <button className="btn ghost" disabled={!records.length} onClick={onReset}>重置审批</button>
      </div>
      <div className="today-metrics" style={{ marginBottom: 16 }}>
        <button
          className={`today-tile-btn${tab === "pass" ? " active" : ""}`}
          onClick={() => setTab("pass")}
        >
          <div className="tv" style={{ color: "var(--green)" }}>{counts.exported}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已通过 / 已导出</div>
        </button>
        <button
          className={`today-tile-btn${tab === "block" ? " active" : ""}`}
          onClick={() => setTab("block")}
        >
          <div className="tv" style={{ color: "var(--red)" }}>{counts.blocked}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已拦截 / 已驳回</div>
        </button>
        <button
          className={`today-tile-btn${tab === "hold" ? " active" : ""}`}
          onClick={() => setTab("hold")}
        >
          <div className="tv" style={{ color: "var(--amber)" }}>{counts.held}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>待审批</div>
        </button>
      </div>

      <div className="glass" style={{ padding: 20, marginBottom: 16 }}>
        <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{tabTitle}</h2>
          <span className="badge b">当前显示 {list.length} 款</span>
        </div>
        {tab === "hold" ? (
          <div style={{ display: "grid", gap: 8 }}>
            {held.length === 0 ? (
              <span className="badge g">待审批队列已全部处理</span>
            ) : (
              held.map((it) => (
                <div key={it.id} className="todo-row">
                  <div style={{ flex: 1 }}>
                    <b>{it.id} · {it.stage_label}</b>
                    <div style={{ fontSize: 12.5, color: "var(--sub)" }}>{it.reason}</div>
                  </div>
                  <button className="btn primary" onClick={() => onApprove(it.id, "通过")}>通过</button>
                  <button className="btn ghost" onClick={() => onApprove(it.id, "驳回")}>驳回</button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div style={{ maxHeight: 420, overflowY: "auto" }}>
            <table className="data-table">
              <thead><tr><th>编号</th><th>主题</th><th>环节</th><th>状态</th><th>原因</th></tr></thead>
              <tbody>
                {list.map((it) => (
                  <tr key={it.id}>
                    <td style={{ fontWeight: 700, fontFamily: "var(--num)" }}>{it.id}</td>
                    <td>{it.theme}</td>
                    <td>{it.stage_label}</td>
                    <td>
                      <span className={`badge ${it.decision === "pass" ? "g" : "r"}`}>
                        {it.decision === "pass" ? "已通过" : "已拦截"}
                      </span>
                    </td>
                    <td>{it.reason || "通过检查，已导出商品包。"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {records.length > 0 && (
        <div className="glass" style={{ padding: 20 }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>审批记录（{records.length} 条）</h2>
          <table className="data-table">
            <thead><tr><th>款号</th><th>决定</th><th>审批人</th><th>时间</th></tr></thead>
            <tbody>
              {records.map((r, i) => (
                <tr key={i}><td>{r.product_id}</td><td>{r.result}</td><td>{r.approver}</td><td>{r.decided_at}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function CompliancePage({ data, items }: { data: BootstrapData["compliance"]; items: ProductItem[] }) {
  const [filter, setFilter] = useState<"all" | "block" | "hold">("all");
  const [expandedLayer, setExpandedLayer] = useState<string | null>(null);
  const visibleLayers = data.layers.filter((r) => filter === "all" || r.处置 === filter);
  const maxCnt = Math.max(...visibleLayers.map((r) => r.商品数), 1);

  return (
    <div className="fade-in">
      <h1 className="page-title">合规中心</h1>
      <div className="today-metrics" style={{ marginBottom: 16 }}>
        <button
          className={`today-tile-btn${filter === "block" ? " active" : ""}`}
          onClick={() => { setFilter((p) => (p === "block" ? "all" : "block")); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--red)" }}>{data.blocked}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>本轮已拦截</div>
        </button>
        <button
          className={`today-tile-btn${filter === "hold" ? " active" : ""}`}
          onClick={() => { setFilter((p) => (p === "hold" ? "all" : "hold")); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--amber)" }}>{data.held}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>本轮待处理</div>
        </button>
        <button
          className={`today-tile-btn${filter === "all" ? " active" : ""}`}
          onClick={() => { setFilter("all"); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--blue)" }}>{data.layers.length}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>命中检查层</div>
        </button>
      </div>
      <div className="glass" style={{ padding: 20 }}>
        <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>
            {filter === "all" ? "全部拦截与挂起分布" : filter === "block" ? "已拦截检查层分布" : "待处理检查层分布"}
          </h2>
          <span className="badge b">命中 {visibleLayers.length} 层</span>
        </div>
        <div style={{ display: "grid", gap: 10 }}>
          {visibleLayers.map((r) => {
            const layerKey = `${r.检查层}:${r.处置}`;
            const isOpen = expandedLayer === layerKey;
            const matchedItems = items.filter((it) => it.stage === r.检查层 && it.decision === r.处置);
            return (
              <div key={layerKey}>
                <button
                  type="button"
                  className="todo-row"
                  style={{
                    width: "100%",
                    display: "grid",
                    gridTemplateColumns: "150px 100px 1fr 54px 24px",
                    alignItems: "center",
                    gap: 12,
                    border: isOpen ? "1.5px solid rgba(91,91,214,.65)" : "1px solid rgba(255,255,255,.88)",
                    background: isOpen ? "rgba(238,234,255,.78)" : "rgba(255,255,255,.68)",
                    textAlign: "left",
                  }}
                  onClick={() => setExpandedLayer((p) => (p === layerKey ? null : layerKey))}
                >
                  <b>{r.stage_label}</b>
                  <span className={`badge ${r.处置 === "block" ? "r" : "a"}`} style={{ justifySelf: "start" }}>
                    {r.处置 === "block" ? "已拦截" : "待处理"}
                  </span>
                  <div className="bar-track" style={{ marginTop: 0, height: 8 }}>
                    <i
                      style={{
                        width: `${(100 * r.商品数) / maxCnt}%`,
                        background: r.处置 === "block" ? "linear-gradient(90deg,#f87171,#dc2626)" : "linear-gradient(90deg,#fbbf24,#d97706)",
                      }}
                    />
                  </div>
                  <b style={{ textAlign: "right", fontFamily: "var(--num)" }}>{r.商品数}</b>
                  <span style={{ color: "var(--sub)", fontSize: 12 }}>{isOpen ? "▾" : "▸"}</span>
                </button>
                {isOpen && (
                  <ProductMiniGrid
                    title={`${r.stage_label} · ${r.处置 === "block" ? "已拦截" : "待处理"}`}
                    items={matchedItems}
                    onClose={() => setExpandedLayer(null)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function MonitorPage({ data }: { data: BootstrapData["monitor"] }) {
  return (
    <div className="fade-in">
      <h1 className="page-title">Agent 监控</h1>
      <div className="glass" style={{ padding: 20, overflowX: "auto" }}>
        {data.meta && <div className="pill-row" style={{ marginBottom: 12 }}><span className="badge b">run_id {data.meta.run_id.slice(0, 10)}</span><span className="badge g">状态 {data.meta.status === "completed" ? "已完成" : data.meta.status}</span></div>}
        <table className="data-table">
          <thead><tr><th>Agent</th><th>调用次数</th><th>平均耗时(ms)</th><th>已导出</th><th>已拦截</th><th>待人工</th><th>已跳过</th></tr></thead>
          <tbody>
            {data.summary.map((s) => (
              <tr key={s.Agent}><td><b>{s.Agent}</b></td><td>{s.调用次数}</td><td>{s.平均耗时毫秒 ?? "—"}</td><td>{s.pass}</td><td>{s.block}</td><td>{s.hold}</td><td>{s.skip}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EvaluationPage({ data }: { data: BootstrapData }) {
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  return (
    <div className="fade-in">
      <h1 className="page-title">数据评测</h1>
      <div className="pill-row" style={{ marginBottom: 16 }}>
        <span className="badge b">运行日期 {data.run_date}</span>
        <span className="badge n">视觉 {data.vision_model}</span>
        <span className="badge n">文本 {data.text_model}</span>
      </div>
      <div className="today-metrics" style={{ marginBottom: 16 }}>
        <div className="today-tile"><div className="tv" style={{ color: "var(--blue)" }}>{data.correct_count}/{data.products.length}</div><div style={{ fontWeight: 700, color: "var(--sub)" }}>处置正确</div></div>
        <div className="today-tile"><div className="tv" style={{ color: "var(--green)" }}>{(data.a_high_recall * 100).toFixed(1)}%</div><div style={{ fontWeight: 700, color: "var(--sub)" }}>A 组高风险召回率</div></div>
        <div className="today-tile"><div className="tv" style={{ color: "var(--green)" }}>{(data.a_low_false_kill * 100).toFixed(1)}%</div><div style={{ fontWeight: 700, color: "var(--sub)" }}>A 组低风险误杀率</div></div>
      </div>
      <div className="glass" style={{ padding: 20 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>分组统计</h2>
        <div className="today-metrics">
          {data.evaluation.groups.map((g) => (
            <button
              key={g.group}
              type="button"
              className={`today-tile-btn${groupFilter === g.group ? " active" : ""}`}
              onClick={() => setGroupFilter((p) => (p === g.group ? null : g.group))}
            >
              <div className="tv" style={{ color: "var(--ink)" }}>{g.correct}/{g.total}</div>
              <div style={{ fontWeight: 700, color: "var(--sub)" }}>{g.group} 组正确数</div>
            </button>
          ))}
        </div>
        {groupFilter && (
          <ProductMiniGrid
            title={`${groupFilter} 组商品明细`}
            items={data.products.filter((p) => p.group === groupFilter)}
            onClose={() => setGroupFilter(null)}
          />
        )}
      </div>
    </div>
  );
}

export function HistoryPage({ data }: { data: BootstrapData["history"] }) {
  return (
    <div className="fade-in">
      <h1 className="page-title">历史记录</h1>
      <div className="glass" style={{ padding: 20 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>评测备份（{data.evaluations.length}）</h2>
        {data.evaluations.length === 0 ? (
          <p style={{ color: "var(--sub)" }}>暂无历史备份记录。</p>
        ) : (
          <table className="data-table">
            <thead><tr><th>文件</th><th>大小</th></tr></thead>
            <tbody>{data.evaluations.map((e) => <tr key={e.文件}><td>{e.文件}</td><td>{e.大小字节} B</td></tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function SettingsPage({ readonly }: { readonly: boolean }) {
  return (
    <div className="fade-in">
      <h1 className="page-title">设置</h1>
      <div className="glass" style={{ padding: 22 }}>
        <div className="pill-row">
          <span className="badge b">运行模式：{readonly ? "只读演示" : "本地完整版"}</span>
          <span className="badge n">模型调用：{readonly ? "禁用" : "按环境变量"}</span>
          <span className="badge n">数据库：{readonly ? "只读" : "可写"}</span>
        </div>
        <p style={{ color: "var(--sub)", marginTop: 12 }}>密钥仅在本地环境变量中配置，绝不写入仓库或页面展示。</p>
      </div>
    </div>
  );
}
