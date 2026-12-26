import { useState } from "react";
import { createPortal } from "react-dom";
import { ProductMiniGrid } from "../components/ProductMiniGrid";
import type { StorePublishEntry } from "../components/PublishModal";
import type { SheinStoreProfile } from "../shein/types";
import { SHEIN_AUTH_LABEL } from "../shein/publishEngine";
import { ALL_STORES, PLATFORMS } from "../data/intake";
import type { IntakeTask, ProductItem, ShopCard } from "../types";

interface Props {
  shops: ShopCard[];
  items?: ProductItem[];
  intakeTasks?: IntakeTask[];
  publishEntries?: Record<string, StorePublishEntry>;
  focusedId: string | null;
  onFocus: (id: string) => void;
  onToggle: (id: string) => void;
  onBatchEnable: (ids: string[], enabled: boolean) => void;
  onBatchPosition: (ids: string[], pos: string) => void;
  onUpdatePosition: (id: string, pos: string) => void;
  onBindShop: (draft: { platform: string; name: string; position: string; daily_cap: number }) => void;
  assignments: Array<Record<string, string | number>>;
  sheinProfiles?: Record<string, SheinStoreProfile>;
  onReauthShop?: (shopId: string) => void;
  onInspectProduct: (item: ProductItem) => void;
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

const SHOP_POSITIONS = ["节日主题店", "日常家居店", "派对布置店", "婚礼花艺店", "摄影棚拍店", "季节限定店"];

type VerifyState = "idle" | "running" | "pass" | "fail";
interface VerifyStep {
  key: "key" | "connect" | "info" | "sync";
  label: string;
  state: VerifyState;
  detail: string;
}

const INITIAL_VERIFY_STEPS: VerifyStep[] = [
  { key: "key", label: "密钥格式校验", state: "idle", detail: "等待开始验证" },
  { key: "connect", label: "连接平台接口", state: "idle", detail: "等待上一步完成" },
  { key: "info", label: "读取店铺信息", state: "idle", detail: "等待上一步完成" },
  { key: "sync", label: "同步商品目录", state: "idle", detail: "等待上一步完成" },
];

export function ShopsPage({
  shops,
  items = [],
  intakeTasks = [],
  publishEntries = {},
  focusedId,
  onFocus,
  onToggle,
  onBatchEnable,
  onBatchPosition,
  onUpdatePosition,
  onBindShop,
  assignments,
  sheinProfiles = {},
  onReauthShop,
  onInspectProduct,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [batchPos, setBatchPos] = useState("");
  const [editPos, setEditPos] = useState("");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizStep, setWizStep] = useState(1);
  const [draft, setDraft] = useState({ platform: PLATFORMS[0] as string, name: "", position: "", daily_cap: "20", apiKey: "" });
  const [step2Errors, setStep2Errors] = useState<{ name?: string; position?: string; daily_cap?: string }>({});
  const [verifySteps, setVerifySteps] = useState<VerifyStep[]>(INITIAL_VERIFY_STEPS);
  const [verifying, setVerifying] = useState(false);
  const [verifyFailed, setVerifyFailed] = useState(false);
  const [verifyPassed, setVerifyPassed] = useState(false);
  const [splitFilter, setSplitFilter] = useState<{ shopId: string; status: "pass" | "block" | "hold" } | null>(null);
  const [reauthShopId, setReauthShopId] = useState<string | null>(null);
  const [reauthKey, setReauthKey] = useState("");
  const [reauthSteps, setReauthSteps] = useState<VerifyStep[]>(INITIAL_VERIFY_STEPS);
  const [reauthRunning, setReauthRunning] = useState(false);
  const [reauthPassed, setReauthPassed] = useState(false);

  const openReauthModal = (shopId: string) => {
    setReauthShopId(shopId);
    setReauthKey("");
    setReauthSteps([
      { key: "key", label: "密钥格式校验", state: "idle", detail: "等待开始验证" },
      { key: "connect", label: "连接平台授权网关", state: "idle", detail: "等待上一步完成" },
      { key: "info", label: "刷新授权令牌与额度", state: "idle", detail: "等待上一步完成" },
      { key: "sync", label: "同步类目与属性模板", state: "idle", detail: "等待上一步完成" },
    ]);
    setReauthRunning(false);
    setReauthPassed(false);
  };

  const runReauthVerification = async () => {
    if (!reauthShopId) return;
    setReauthRunning(true);
    setReauthPassed(false);
    const setStep = (idx: number, state: VerifyState, detail: string) => {
      setReauthSteps((prev) => prev.map((st, i) => (i === idx ? { ...st, state, detail } : st)));
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setStep(0, "running", "正在检查密钥长度与字符格式…");
    await sleep(280);
    const k = reauthKey.trim();
    const keyValid = /^[A-Za-z0-9_-]{12,}$/.test(k) && /[A-Za-z]/.test(k) && /\d/.test(k);
    if (!keyValid) {
      setStep(0, "fail", k ? "密钥格式无效：需至少 12 位且包含字母与数字" : "请先填写授权密钥（可点击下方填入演示密钥）");
      setReauthRunning(false);
      return;
    }
    setStep(0, "pass", "密钥格式合法（演示校验）");

    setStep(1, "running", "正在连接 SHEIN 授权网关…");
    await sleep(320);
    if (k.toLowerCase().includes("fail") || k.toLowerCase().includes("bad")) {
      setStep(1, "fail", "平台返回鉴权失败，请检查密钥后重试");
      setReauthRunning(false);
      return;
    }
    setStep(1, "pass", "已连通平台网关（演示校验）");

    setStep(2, "running", `正在为 ${reauthShopId} 刷新授权令牌与今日额度…`);
    await sleep(300);
    setStep(2, "pass", `${reauthShopId} 授权已续期，今日额度已恢复至 20/20`);

    setStep(3, "running", "正在同步最新类目与属性模板…");
    await sleep(280);
    setStep(3, "pass", "类目与属性模板同步完成");

    setReauthRunning(false);
    setReauthPassed(true);
  };

  const getStoreItems = (shopId: string, status: "pass" | "block" | "hold"): ProductItem[] => {
    const out: ProductItem[] = [];
    const seen = new Set<string>();
    // 先按 liveAssignments 匹配的统一 items（已包含 intakeTasks，避免重复渲染）
    const assignedIds = new Set(assignments.filter((r) => String(r["店铺"]) === shopId).map((r) => String(r["商品编号"])));
    if (status === "pass") {
      items
        .filter((it) => it.decision === "pass" && assignedIds.has(it.id))
        .forEach((it) => {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            out.push(it);
          }
        });
    } else {
      items
        .filter((it) => it.decision === status && !it.in_season_pool && assignedIds.has(it.id))
        .forEach((it) => {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            out.push(it);
          }
        });
    }
    // 补充尚未进入 liveAssignments 的会话内待审/拦截任务（去重）
    intakeTasks.forEach((t) => {
      const mappedStatus: "pass" | "block" | "hold" = t.stage === "待上架" || t.stage === "已上架" ? "pass" : t.stage === "已拦截" ? "block" : "hold";
      if (mappedStatus === status && t.stores.includes(shopId) && !seen.has(t.id)) {
        seen.add(t.id);
        out.push({
          id: t.id,
          group: "intake",
          expected: mappedStatus,
          decision: mappedStatus,
          risk_level: t.risk,
          stage: "intake",
          stage_label: t.user_edited ? `${t.stage}·已改` : t.stage,
          status_label: t.stage,
          risk_badge: t.risk === "medium" ? "中风险" : "低风险",
          reason: `${t.title}${t.price_yuan ? ` · ¥${t.price_yuan}` : ""} · ${t.note}`,
          theme: t.theme,
          style: t.source,
          size: "150×200 cm",
          material: "涤纶",
          image_file: t.image_file || "E33_新年烟花.jpg",
          image_url: t.image_url,
        });
      }
    });
    return out;
  };

  const openWizard = () => {
    setWizStep(1);
    setDraft({ platform: PLATFORMS[0] as string, name: "", position: "", daily_cap: "20", apiKey: "" });
    setStep2Errors({});
    setVerifySteps(INITIAL_VERIFY_STEPS);
    setVerifying(false);
    setVerifyFailed(false);
    setVerifyPassed(false);
    setWizardOpen(true);
  };

  const validateAndGoStep3 = () => {
    const errs: { name?: string; position?: string; daily_cap?: string } = {};
    if (!draft.name.trim()) {
      errs.name = "请填写店铺名称";
    }
    if (!draft.position.trim()) {
      errs.position = "请选择店铺定位";
    }
    if (!/^[1-9]\d*$/.test(draft.daily_cap.trim())) {
      errs.daily_cap = "请输入正整数（如 20）";
    }
    setStep2Errors(errs);
    if (Object.keys(errs).length === 0) {
      setVerifySteps(INITIAL_VERIFY_STEPS);
      setVerifyFailed(false);
      setVerifyPassed(false);
      setWizStep(3);
    }
  };

  const runVerification = async () => {
    setVerifying(true);
    setVerifyFailed(false);
    setVerifyPassed(false);
    setVerifySteps(INITIAL_VERIFY_STEPS);

    const setStep = (idx: number, state: VerifyState, detail: string) => {
      setVerifySteps((prev) => prev.map((st, i) => (i === idx ? { ...st, state, detail } : st)));
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // 1. 密钥格式校验（真实格式规则）
    setStep(0, "running", "正在检查密钥长度与字符格式…");
    await sleep(360);
    const k = draft.apiKey.trim();
    const keyValid = /^[A-Za-z0-9_-]{12,}$/.test(k) && /[A-Za-z]/.test(k) && /\d/.test(k);
    if (!keyValid) {
      setStep(0, "fail", k ? "密钥格式无效：需至少 12 位且包含字母与数字" : "请先填写授权密钥（如 sk-demo-202601）");
      setVerifying(false);
      setVerifyFailed(true);
      return;
    }
    setStep(0, "pass", "密钥格式合法（演示校验）");

    // 2. 连接平台接口
    setStep(1, "running", `正在连接 ${draft.platform} 授权网关…`);
    await sleep(420);
    if (k.toLowerCase().includes("fail") || k.toLowerCase().includes("bad")) {
      setStep(1, "fail", `${draft.platform} 返回鉴权失败，请检查密钥后重试`);
      setVerifying(false);
      setVerifyFailed(true);
      return;
    }
    setStep(1, "pass", `已连通 ${draft.platform} 网关（演示校验）`);

    // 3. 读取店铺信息
    setStep(2, "running", "正在读取店铺档案与权限…");
    await sleep(380);
    setStep(2, "pass", `已读取「${draft.name.trim()}」· ${draft.position}`);

    // 4. 同步商品目录
    setStep(3, "running", "正在同步初始商品与类目映射…");
    await sleep(420);
    setStep(3, "pass", `商品目录就绪，目标 ${draft.daily_cap} 款/天`);

    setVerifying(false);
    setVerifyPassed(true);
  };

  const active = shops.find((s) => s.id === focusedId) ?? shops[0];
  const toggleSelect = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>店铺管理</h1>
        <button className="btn primary" onClick={openWizard}>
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
                    {(() => {
                      const pubCnt = Object.values(publishEntries).filter((e) => e.store === s.id && e.status === "published").length;
                      return pubCnt > 0 ? <span className="badge b">已上架 {pubCnt}</span> : null;
                    })()}
                  </div>
                </div>
                <Ring pct={s.progress_pct} allocated={s.allocated} cap={s.daily_cap} color={color} />
              </div>
              <div className="spark-grid">
                <Spark label="曝光" values={s.spark_exposure} cls="p" />
                <Spark label="转化" values={s.spark_conv} cls="b" />
                <Spark label="合规" values={s.spark_compliance} cls="g" />
              </div>
              {(() => {
                const sp = sheinProfiles[s.id];
                if (!sp) return null;
                const authMeta = SHEIN_AUTH_LABEL[sp.authStatus];
                return (
                  <div
                    style={{
                      marginBottom: 10,
                      padding: "8px 10px",
                      borderRadius: 12,
                      background: "rgba(246, 244, 252, 0.85)",
                      border: "1px solid var(--line-soft)",
                      fontSize: 11.5,
                      lineHeight: 1.55,
                      color: "var(--sub)",
                    }}
                  >
                    <div className="pill-row" style={{ gap: 6, marginBottom: 3 }}>
                      <span className="badge n" style={{ fontSize: 10.5, padding: "1px 7px" }}>演示适配层</span>
                      <span className={`badge ${authMeta.cls}`} style={{ fontSize: 10.5, padding: "1px 7px" }}>
                        授权：{authMeta.text}
                      </span>
                      <span style={{ fontWeight: 700, color: "var(--ink)" }}>{sp.site} · {sp.currency}</span>
                      {sp.authStatus !== "authorized" && onReauthShop && (
                        <button
                          type="button"
                          className="btn primary"
                          style={{ marginLeft: "auto", padding: "3px 10px", fontSize: 11, borderRadius: 99 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            openReauthModal(s.id);
                          }}
                        >
                          {sp.authStatus === "expired" ? "重新授权" : "立即授权"}
                        </button>
                      )}
                    </div>
                    <div>
                      今日额度：<b style={{ color: "var(--ink)", fontFamily: "var(--num)" }}>{sp.remainingQuota}/{sp.dailyQuota}</b>
                      　·　类目：<b>{sp.categoryVersion}</b>
                    </div>
                    <div>
                      属性模板：{sp.attrTemplateVersion}　·　同步：{sp.categorySyncedAt}
                    </div>
                  </div>
                );
              })()}
              <div className="split-grid" onClick={(e) => e.stopPropagation()}>
                {([
                  { key: "pass" as const, val: s.allocated, lbl: "已分配", color: "var(--green)" },
                  { key: "block" as const, val: s.blocked_est, lbl: "已拦截", color: "var(--red)" },
                  { key: "hold" as const, val: s.held_est, lbl: "待人工", color: "var(--amber)" },
                ]).map((b) => {
                  const isAct = splitFilter?.shopId === s.id && splitFilter?.status === b.key;
                  return (
                    <button
                      key={b.key}
                      type="button"
                      className={`split-box${isAct ? " active" : ""}`}
                      onClick={() => {
                        onFocus(s.id);
                        setEditPos(s.position);
                        setSplitFilter((prev) =>
                          prev && prev.shopId === s.id && prev.status === b.key ? null : { shopId: s.id, status: b.key }
                        );
                      }}
                    >
                      <b style={{ color: b.color }}>{b.val}</b>
                      <span style={{ fontSize: 11, color: "var(--sub)", fontWeight: 700 }}>{b.lbl}</span>
                    </button>
                  );
                })}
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

      {splitFilter && (
        <div className="scrim" onClick={() => setSplitFilter(null)}>
          <div
            className="modal"
            style={{ width: "min(960px, 94vw)", maxHeight: "86vh", overflowY: "auto", padding: "20px 22px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <ProductMiniGrid
              title={`${shops.find((s) => s.id === splitFilter.shopId)?.name ?? splitFilter.shopId} · ${
                splitFilter.status === "pass" ? "已上架商品" : splitFilter.status === "block" ? "已拦截商品" : "待人工商品"
              }`}
              items={getStoreItems(splitFilter.shopId, splitFilter.status)}
              onClose={() => setSplitFilter(null)}
              onInspectProduct={onInspectProduct}
            />
          </div>
        </div>
      )}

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
              <tr><th>店铺</th><th>编号</th><th>标题</th><th>售价</th><th>状态</th></tr>
            </thead>
            <tbody>
              {assignments.slice(0, 12).map((row, idx) => {
                const pid = String(row["商品编号"]);
                const matched = items.find((p) => p.id === pid);
                const statusStr = String(row["状态"] || "待上架");
                const openRow = () => {
                  if (matched) {
                    onInspectProduct(matched);
                    return;
                  }
                  onInspectProduct({
                    id: pid,
                    group: "assignment",
                    expected: "pass",
                    decision: "pass",
                    risk_level: "low",
                    stage: "export",
                    stage_label: statusStr,
                    status_label: statusStr,
                    risk_badge: "低风险",
                    reason: String(row["原因"] || "已分配至店铺"),
                    theme: "通用",
                    style: String(row["店铺"]),
                    size: "",
                    material: "",
                    cost_cents: Math.round(Number(row["价格（分）"] || 0) / 2.2),
                    image_file: "",
                    package: {
                      title: String(row["标题"] || pid),
                      activity_price: Number(row["价格（分）"] || 0) / 100,
                    },
                  });
                };
                return (
                  <tr
                    key={idx}
                    role="button"
                    tabIndex={0}
                    className="clickable-row"
                    aria-label={`查看 ${pid} 商品详情`}
                    onClick={openRow}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openRow();
                      }
                    }}
                  >
                    <td>{row["店铺"]}</td>
                    <td style={{ fontFamily: "var(--num)", fontWeight: 700 }}>{pid}</td>
                    <td>{row["标题"]}</td>
                    <td style={{ fontFamily: "var(--num)", fontWeight: 700 }}>¥{(Number(row["价格（分）"]) / 100).toFixed(0)}</td>
                    <td>
                      <span className={`badge ${row["状态"] === "已上架" ? "b" : "g"}`}>
                        {statusStr}
                      </span>
                    </td>
                  </tr>
                );
              })}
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
              <div style={{ display: "grid", gap: 13 }}>
                <div className="field-wrap">
                  <label className="field-lbl">店铺名称<i>*</i></label>
                  <input
                    className={`text-input rect-input${step2Errors.name ? " invalid" : ""}`}
                    value={draft.name}
                    onChange={(e) => {
                      setDraft({ ...draft, name: e.target.value });
                      if (step2Errors.name) setStep2Errors((prev) => ({ ...prev, name: undefined }));
                    }}
                    placeholder={`如：北美${draft.platform}节日店`}
                    aria-label="店铺名称"
                  />
                  {step2Errors.name && <span className="field-err">{step2Errors.name}</span>}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div className="field-wrap">
                    <label className="field-lbl">店铺定位<i>*</i></label>
                    <select
                      className={`text-input rect-input${step2Errors.position ? " invalid" : ""}`}
                      value={draft.position}
                      onChange={(e) => {
                        setDraft({ ...draft, position: e.target.value });
                        if (step2Errors.position) setStep2Errors((prev) => ({ ...prev, position: undefined }));
                      }}
                      aria-label="店铺定位"
                    >
                      <option value="">请选择定位</option>
                      {SHOP_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>{pos}</option>
                      ))}
                    </select>
                    {step2Errors.position && <span className="field-err">{step2Errors.position}</span>}
                  </div>

                  <div className="field-wrap">
                    <label className="field-lbl">每日上新数<i>*</i></label>
                    <input
                      className={`text-input rect-input${step2Errors.daily_cap ? " invalid" : ""}`}
                      type="text"
                      inputMode="numeric"
                      value={draft.daily_cap}
                      onChange={(e) => {
                        setDraft({ ...draft, daily_cap: e.target.value });
                        if (step2Errors.daily_cap) setStep2Errors((prev) => ({ ...prev, daily_cap: undefined }));
                      }}
                      placeholder="正整数，如 20"
                      aria-label="每日上新数"
                    />
                    {step2Errors.daily_cap && <span className="field-err">{step2Errors.daily_cap}</span>}
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                  <button className="btn ghost" onClick={() => setWizStep(1)}>← 上一步</button>
                  <button className="btn primary" onClick={validateAndGoStep3}>下一步 →</button>
                </div>
              </div>
            )}
            {wizStep === 3 && (
              <div style={{ display: "grid", gap: 13 }}>
                <div className="field-wrap">
                  <div className="pill-row" style={{ justifyContent: "space-between" }}>
                    <label className="field-lbl">{draft.platform} 授权密钥<i>*</i></label>
                    <span className="badge n" style={{ fontSize: 11 }}>演示校验 · 可用 sk-demo-202601</span>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      className={`text-input rect-input${verifyFailed && verifySteps[0].state === "fail" ? " invalid" : ""}`}
                      type="text"
                      value={draft.apiKey}
                      onChange={(e) => {
                        setDraft({ ...draft, apiKey: e.target.value });
                        if (verifyPassed || verifyFailed) {
                          setVerifyPassed(false);
                          setVerifyFailed(false);
                          setVerifySteps(INITIAL_VERIFY_STEPS);
                        }
                      }}
                      placeholder="至少 12 位字母与数字，如 sk-demo-202601"
                      aria-label="授权密钥"
                      disabled={verifying}
                    />
                    <button
                      type="button"
                      className="btn primary"
                      style={{ whiteSpace: "nowrap", padding: "0 18px" }}
                      disabled={verifying}
                      onClick={runVerification}
                    >
                      {verifying ? "验证中…" : verifyFailed ? "重试验证" : verifyPassed ? "重新验证" : "开始验证"}
                    </button>
                  </div>
                </div>

                <div className="verify-list">
                  {verifySteps.map((st, idx) => (
                    <div key={st.key} className={`verify-item ${st.state}`}>
                      <span className="verify-ico">
                        {st.state === "pass" ? "✓" : st.state === "fail" ? "!" : st.state === "running" ? "…" : idx + 1}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 13.5 }}>{st.label}</div>
                        <div style={{ fontSize: 12, color: st.state === "fail" ? "var(--red)" : "var(--sub)", fontWeight: 700, marginTop: 2 }}>
                          {st.detail}
                        </div>
                      </div>
                      <span className={`badge ${st.state === "pass" ? "g" : st.state === "fail" ? "r" : st.state === "running" ? "b" : "n"}`} style={{ fontSize: 11 }}>
                        {st.state === "pass" ? "已通过" : st.state === "fail" ? "失败" : st.state === "running" ? "检查中" : "待执行"}
                      </span>
                    </div>
                  ))}
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 2 }}>
                  <button className="btn ghost" disabled={verifying} onClick={() => setWizStep(2)}>← 上一步</button>
                  <button className="btn primary" disabled={!verifyPassed} onClick={() => setWizStep(4)}>
                    下一步 →
                  </button>
                </div>
              </div>
            )}
            {wizStep === 4 && (
              <div style={{ display: "grid", gap: 12 }}>
                <div className="shop-card focused">
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{draft.name.trim()}</div>
                  <div className="pill-row" style={{ marginTop: 8 }}>
                    <span className="badge b">{draft.platform}</span>
                    <span className="badge a">{draft.position}</span>
                    <span className="badge g">目标 {Number(draft.daily_cap)} 款/天</span>
                    <span className="badge g">已连接</span>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <button className="btn ghost" onClick={() => setWizStep(3)}>← 上一步</button>
                  <button
                    className="btn primary"
                    onClick={() => {
                      onBindShop({
                        platform: draft.platform,
                        name: draft.name.trim(),
                        position: draft.position,
                        daily_cap: Number(draft.daily_cap),
                      });
                      setWizardOpen(false);
                    }}
                  >
                    完成绑定
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {reauthShopId &&
        createPortal(
          <div className="scrim" onClick={() => !reauthRunning && setReauthShopId(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>
                {reauthShopId} · 平台授权续期（演示校验）
              </h2>
              <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={reauthRunning} onClick={() => setReauthShopId(null)}>✕</button>
            </div>
            <div style={{ display: "grid", gap: 12 }}>
              <div>
                <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                  <label style={{ fontSize: 12.5, fontWeight: 800 }}>平台授权密钥（演示）</label>
                  <button
                    type="button"
                    className="pick-chip"
                    style={{ padding: "2px 9px", fontSize: 11 }}
                    disabled={reauthRunning}
                    onClick={() => setReauthKey("sk-shein-demo-202612")}
                  >
                    填入演示密钥
                  </button>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="text-input rect-input"
                    value={reauthKey}
                    onChange={(e) => setReauthKey(e.target.value)}
                    placeholder="输入 ≥12 位含字母数字的密钥，如 sk-shein-demo-202612"
                    disabled={reauthRunning}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    style={{ whiteSpace: "nowrap" }}
                    disabled={reauthRunning}
                    onClick={runReauthVerification}
                  >
                    {reauthRunning ? "验证中…" : "开始验证"}
                  </button>
                </div>
              </div>
              <div className="verify-list">
                {reauthSteps.map((st, idx) => (
                  <div key={st.key} className={`verify-item ${st.state}`}>
                    <span className="verify-ico">
                      {st.state === "pass" ? "✓" : st.state === "fail" ? "!" : st.state === "running" ? "…" : idx + 1}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 13.5 }}>{st.label}</div>
                      <div style={{ fontSize: 12, color: st.state === "fail" ? "var(--red)" : "var(--sub)", fontWeight: 700, marginTop: 2 }}>
                        {st.detail}
                      </div>
                    </div>
                    <span className={`badge ${st.state === "pass" ? "g" : st.state === "fail" ? "r" : st.state === "running" ? "b" : "n"}`} style={{ fontSize: 11 }}>
                      {st.state === "pass" ? "已通过" : st.state === "fail" ? "失败" : st.state === "running" ? "检查中" : "待执行"}
                    </span>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button type="button" className="btn ghost" disabled={reauthRunning} onClick={() => setReauthShopId(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!reauthPassed}
                  onClick={() => {
                    onReauthShop?.(reauthShopId);
                    setReauthShopId(null);
                  }}
                >
                  确认恢复授权
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
}
