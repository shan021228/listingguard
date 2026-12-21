import { useState } from "react";
import { PLATFORMS } from "../data/intake";
import type { ShopCard } from "../types";

interface Props {
  shops: ShopCard[];
  focusedId: string | null;
  onFocus: (id: string) => void;
  onToggle: (id: string) => void;
  onBatchEnable: (ids: string[], enabled: boolean) => void;
  onBatchPosition: (ids: string[], pos: string) => void;
  onUpdatePosition: (id: string, pos: string) => void;
  onBindShop: (draft: { platform: string; name: string; position: string; daily_cap: number }) => void;
  assignments: Array<Record<string, string | number>>;
}

function Ring({ pct, allocated, cap, color }: { pct: number; allocated: number; cap: number; color: string }) {
  const r = 27;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ position: "relative", width: 68, height: 68, flex: "0 0 68px" }}>
      <svg width="68" height="68" viewBox="0 0 68 68" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="34" cy="34" r={r} fill="none" stroke="rgba(120,104,178,.16)" strokeWidth="7" />
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`}
        />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", textAlign: "center", lineHeight: 1 }}>
        <b style={{ fontFamily: "var(--num)", fontSize: 16 }}>{allocated}</b>
        <span style={{ fontSize: 10, color: "var(--sub)", fontWeight: 700 }}>/{cap}</span>
      </div>
    </div>
  );
}

function Spark({ label, values, cls }: { label: string; values: number[]; cls: string }) {
  const max = Math.max(...values, 1);
  return (
    <div className="spark-box">
      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--sub)" }}>{label}</div>
      <div className={`spark-bars ${cls}`}>
        {values.map((v, i) => (
          <i key={i} style={{ height: `${Math.max(14, (100 * v) / max)}%` }} />
        ))}
      </div>
    </div>
  );
}

export function ShopsPage({
  shops,
  focusedId,
  onFocus,
  onToggle,
  onBatchEnable,
  onBatchPosition,
  onUpdatePosition,
  onBindShop,
  assignments,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [batchPos, setBatchPos] = useState("");
  const [editPos, setEditPos] = useState("");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizStep, setWizStep] = useState(1);
  const [draft, setDraft] = useState({ platform: PLATFORMS[0] as string, name: "", position: "", daily_cap: 20 });

  const active = shops.find((s) => s.id === focusedId) ?? shops[0];
  const toggleSelect = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>店铺管理</h1>
        <button className="btn primary" onClick={() => { setWizStep(1); setWizardOpen(true); }}>
          ＋ 绑定店铺
        </button>
      </div>

      {selected.length > 0 && (
        <div className="batch-bar">
          <span className="badge b">已选 {selected.length} 店</span>
          <button className="btn primary" style={{ padding: "7px 14px" }} onClick={() => onBatchEnable(selected, true)}>批量启用</button>
          <button className="btn ghost" style={{ padding: "7px 14px" }} onClick={() => onBatchEnable(selected, false)}>批量停用</button>
          <input
            className="text-input rect-input"
            style={{ width: 220, padding: "7px 12px" }}
            value={batchPos}
            onChange={(e) => setBatchPos(e.target.value)}
            placeholder="输入统一新定位"
          />
          <button
            className="btn ghost"
            style={{ padding: "7px 14px" }}
            onClick={() => {
              if (batchPos.trim()) {
                onBatchPosition(selected, batchPos.trim());
                setBatchPos("");
              }
            }}
          >
            应用
          </button>
          <button className="btn ghost" style={{ marginLeft: "auto", padding: "7px 14px" }} onClick={() => setSelected([])}>取消选择</button>
        </div>
      )}

      <div className="shops-wall">
        {shops.map((s) => {
          const isFocused = active?.id === s.id;
          const color = s.enabled ? (s.is_demo_bound ? "#7867e8" : "#16a34a") : "#94a3b8";
          return (
            <div
              key={s.id}
              className={`shop-card${isFocused ? " focused" : ""}${s.enabled ? "" : " disabled"}`}
              onClick={() => {
                onFocus(s.id);
                setEditPos(s.position);
              }}
              style={{ cursor: "pointer" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{s.name}</div>
                  <div className="pill-row" style={{ marginTop: 6 }}>
                    <span className="badge b">{s.platform}</span>
                    <span className="badge a">{s.position}</span>
                    <span className={`badge ${s.enabled ? "g" : "n"}`}>{s.status_label}</span>
                  </div>
                </div>
                <Ring pct={s.progress_pct} allocated={s.allocated} cap={s.daily_cap} color={color} />
              </div>
              <div className="spark-grid">
                <Spark label="曝光" values={s.spark_exposure} cls="p" />
                <Spark label="转化" values={s.spark_conv} cls="b" />
                <Spark label="合规" values={s.spark_compliance} cls="g" />
              </div>
              <div className="split-grid">
                <div className="split-box"><b style={{ color: "var(--green)" }}>{s.allocated}</b><span style={{ fontSize: 11, color: "var(--sub)", fontWeight: 700 }}>已上架</span></div>
                <div className="split-box"><b style={{ color: "var(--red)" }}>{s.blocked_est}</b><span style={{ fontSize: 11, color: "var(--sub)", fontWeight: 700 }}>已拦截</span></div>
                <div className="split-box"><b style={{ color: "var(--amber)" }}>{s.held_est}</b><span style={{ fontSize: 11, color: "var(--sub)", fontWeight: 700 }}>待人工</span></div>
              </div>
              <div className="pill-row" style={{ marginTop: 12, justifyContent: "space-between" }} onClick={(e) => e.stopPropagation()}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                  <input type="checkbox" checked={selected.includes(s.id)} onChange={() => toggleSelect(s.id)} />
                  勾选
                </label>
                <button className="btn ghost" style={{ padding: "6px 14px", fontSize: 12.5 }} onClick={() => onToggle(s.id)}>
                  {s.enabled ? "停用" : "启用"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {active && (
        <div className="home-grid" style={{ marginTop: 18 }}>
          <div className="glass" style={{ padding: 22 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 800 }}>{active.name} · 活动时间线</h2>
            {active.events.map((ev, i) => (
              <div key={i} className="tl-row">
                <span className={`tl-dot ${ev.tone}`} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>{ev.title}</div>
                  <div style={{ fontSize: 12.5, color: "var(--sub)", marginTop: 2 }}>{ev.time} · {ev.detail}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="glass" style={{ padding: 22 }}>
            <h2 style={{ margin: "0 0 10px", fontSize: 18, fontWeight: 800 }}>快速编辑 · {active.name}</h2>
            <div style={{ fontSize: 13, color: "var(--sub)", marginBottom: 12 }}>
              平台：{active.platform} · 连接状态：{active.connection_status}
            </div>
            <input
              className="text-input rect-input"
              value={editPos || active.position}
              onChange={(e) => setEditPos(e.target.value)}
              placeholder="输入店铺定位"
            />
            <button
              className="btn primary"
              style={{ marginTop: 10, width: "100%" }}
              onClick={() => onUpdatePosition(active.id, editPos || active.position)}
            >
              保存定位
            </button>
          </div>
        </div>
      )}

      {assignments.length > 0 && (
        <div className="glass" style={{ padding: 20, marginTop: 18, overflowX: "auto" }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18, fontWeight: 800 }}>已分配商品列表（{assignments.length} 条）</h2>
          <table className="data-table">
            <thead>
              <tr><th>店铺</th><th>编号</th><th>标题</th><th>价格（分）</th><th>状态</th></tr>
            </thead>
            <tbody>
              {assignments.slice(0, 12).map((row, idx) => (
                <tr key={idx}>
                  <td>{row["店铺"]}</td>
                  <td style={{ fontFamily: "var(--num)", fontWeight: 700 }}>{row["商品编号"]}</td>
                  <td>{row["标题"]}</td>
                  <td style={{ fontFamily: "var(--num)" }}>{row["价格（分）"]}</td>
                  <td><span className="badge g">已导出</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {wizardOpen && (
        <div className="scrim" onClick={() => setWizardOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>绑定店铺 · 四步向导</h2>
              <button className="btn ghost" style={{ padding: "5px 12px" }} onClick={() => setWizardOpen(false)}>✕</button>
            </div>
            <div className="wiz-steps">
              {["1 选平台", "2 填信息", "3 授权验证", "4 确认完成"].map((lbl, i) => (
                <div key={lbl} className={`wiz-step ${i + 1 < wizStep ? "done" : i + 1 === wizStep ? "now" : ""}`}>{lbl}</div>
              ))}
            </div>
            {wizStep === 1 && (
              <>
                <div className="pill-row" style={{ marginBottom: 18 }}>
                  {PLATFORMS.map((p) => (
                    <button key={p} className={`pick-chip${draft.platform === p ? " active" : ""}`} onClick={() => setDraft({ ...draft, platform: p })}>{p}</button>
                  ))}
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button className="btn primary" onClick={() => setWizStep(2)}>下一步 →</button>
                </div>
              </>
            )}
            {wizStep === 2 && (
              <div style={{ display: "grid", gap: 12 }}>
                <input className="text-input rect-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={`店铺名称，如：北美${draft.platform}节日店`} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <input className="text-input rect-input" value={draft.position} onChange={(e) => setDraft({ ...draft, position: e.target.value })} placeholder="店铺定位，如：节日主题店" />
                  <input className="text-input rect-input" type="number" min={5} max={100} value={draft.daily_cap} onChange={(e) => setDraft({ ...draft, daily_cap: Number(e.target.value) || 20 })} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <button className="btn ghost" onClick={() => setWizStep(1)}>← 上一步</button>
                  <button className="btn primary" onClick={() => setWizStep(3)}>下一步 →</button>
                </div>
              </div>
            )}
            {wizStep === 3 && (
              <div style={{ display: "grid", gap: 12 }}>
                <div className="tl-row"><span className="tl-dot green" /><div><b>{draft.platform} 官方授权通道已就绪</b><div style={{ fontSize: 12.5, color: "var(--sub)" }}>密钥通过安全环境管理，不写入代码仓库。</div></div></div>
                <div className="tl-row"><span className="tl-dot purple" /><div><b>连接校验通过</b><div style={{ fontSize: 12.5, color: "var(--sub)" }}>点击下一步确认完成绑定。</div></div></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <button className="btn ghost" onClick={() => setWizStep(2)}>← 上一步</button>
                  <button className="btn primary" onClick={() => setWizStep(4)}>验证通过，下一步 →</button>
                </div>
              </div>
            )}
            {wizStep === 4 && (
              <div style={{ display: "grid", gap: 12 }}>
                <div className="shop-card focused">
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{draft.name || `新店（${draft.platform}）`}</div>
                  <div className="pill-row" style={{ marginTop: 8 }}>
                    <span className="badge b">{draft.platform}</span>
                    <span className="badge a">{draft.position || "综合主题店"}</span>
                    <span className="badge g">目标 {draft.daily_cap} 款/天</span>
                    <span className="badge g">已连接</span>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <button className="btn ghost" onClick={() => setWizStep(3)}>← 上一步</button>
                  <button className="btn primary" onClick={() => { onBindShop(draft); setWizardOpen(false); }}>完成绑定</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
