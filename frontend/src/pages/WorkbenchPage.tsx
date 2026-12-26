import { useState } from "react";
import { CountUp } from "../components/CountUp";
import { Donut } from "../components/Donut";
import { ProductMiniGrid } from "../components/ProductMiniGrid";
import { ALL_STORES, extractAndSearch, type CandidateItem } from "../data/intake";
import { executeComplianceCheck, type ComplianceRuleConfig } from "../components/IntakePipelineModal";
import type { IntakeTask, ModuleId, ProductItem, ShopCard } from "../types";

interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  fields?: Array<[string, string]>;
  candidates?: CandidateItem[];
}

interface Props {
  items: ProductItem[];
  shops: ShopCard[];
  counts: { exported: number; published?: number; blocked: number; held: number; seasonPool?: number };
  complianceRules?: ComplianceRuleConfig;
  hasDecisions: boolean;
  onApprove: (id: string, result: "通过" | "驳回") => void;
  onResetApprovals: () => void;
  onCreateTasks: (tasks: IntakeTask[]) => void;
  onOpenShop: (shopId: string) => void;
  onJumpFilter: (filter: "pass" | "block" | "hold" | "season") => void;
  onNavigate: (mod: ModuleId) => void;
  onInspectProduct: (item: ProductItem) => void;
}

export function WorkbenchPage({
  items,
  shops,
  counts,
  complianceRules,
  hasDecisions,
  onApprove,
  onResetApprovals,
  onCreateTasks,
  onOpenShop,
  onJumpFilter,
  onInspectProduct,
}: Props) {
  const [entryMode, setEntryMode] = useState<"find" | "upload">("find");
  const [searchSource, setSearchSource] = useState<"live" | "demo">("live");
  const [searching, setSearching] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatCtx, setChatCtx] = useState<{ theme: string | null; priceMax: number | null; excludeIds: string[]; lastCandidates: CandidateItem[] }>({
    theme: null, priceMax: null, excludeIds: [], lastCandidates: [],
  });
  const [targetStores, setTargetStores] = useState<string[]>([ALL_STORES[0]]);
  const [storeSelectMode, setStoreSelectMode] = useState<"single" | "multi">("single");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [upTitle, setUpTitle] = useState("");
  const [upMaterial, setUpMaterial] = useState("涤纶");
  const [upSize, setUpSize] = useState("150×200 cm");
  const [upPreview, setUpPreview] = useState<string | null>(null);
  const [upTip, setUpTip] = useState<{ text: string; cls: "g" | "r" | "a" } | null>(null);
  const [pipeFilter, setPipeFilter] = useState<string | null>(null);
  const [todayFilter, setTodayFilter] = useState<"pass" | "block" | "hold" | "season" | null>(null);

  const published = counts.published ?? 0;
  const seasonPool = counts.seasonPool ?? 0;
  const total = items.length;
  const doneCount = counts.exported + published + counts.blocked;
  const progPct = total ? (100 * doneCount) / total : 0;
  const heldItems = items.filter((i) => i.decision === "hold" && !i.in_season_pool);
  const allocatedTotal = shops.reduce((acc, s) => acc + s.allocated, 0);

  const toggleStore = (sid: string) => {
    if (storeSelectMode === "single") {
      setTargetStores([sid]);
      return;
    }
    setTargetStores((prev) =>
      prev.includes(sid) ? (prev.length > 1 ? prev.filter((x) => x !== sid) : prev) : [...prev, sid]
    );
  };

  const sendQuery = async (q: string) => {
    const clean = q.trim();
    if (!clean || searching) return;
    const localRes = extractAndSearch(clean, chatCtx);
    setInput("");
    setPickedIds([]);

    if (searchSource === "live") {
      setSearching(true);
      setMessages((prev) => [
        ...prev,
        { role: "user", text: clean },
      ]);
      const themeField = localRes.fields.find(([k]) => k === "主题")?.[1] ?? localRes.theme;
      const colorField = localRes.fields.find(([k]) => k === "颜色")?.[1] ?? null;
      try {
        const resp = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: clean,
            theme: themeField,
            color: colorField,
            priceMax: localRes.priceMax,
          }),
        });
        const data = await resp.json();
        if (data?.mode === "live" && Array.isArray(data.results) && data.results.length > 0) {
          const providerLabel =
            data.provider === "serper"
              ? "已通过 Google Shopping 实时比价（SHEIN 优先，含真实售价）"
              : "已通过 Tavily 联网检索 SHEIN 公开页面";
          setMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              text: `${providerLabel}，找到 ${data.results.length} 款候选（关键词：${data.query}）：`,
              fields: [...localRes.fields, ["数据源", data.provider === "serper" ? "实时比价" : "SHEIN 联网"]],
              candidates: data.results,
            },
          ]);
          setChatCtx({
            theme: localRes.theme,
            priceMax: localRes.priceMax,
            excludeIds: [],
            lastCandidates: data.results,
          });
          setSearching(false);
          return;
        }
        // Gracefully fall back to local demo pool with honest reason
        const note = data?.reason ? `（${data.reason}）` : "";
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: `${localRes.text}${note}`, fields: localRes.fields, candidates: localRes.candidates },
        ]);
        setChatCtx({
          theme: localRes.theme,
          priceMax: localRes.priceMax,
          excludeIds: localRes.excludeIds,
          lastCandidates: localRes.candidates,
        });
      } catch {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: `${localRes.text}（当前环境未连接联网搜索接口，已回退演示候选池。）`, fields: localRes.fields, candidates: localRes.candidates },
        ]);
        setChatCtx({
          theme: localRes.theme,
          priceMax: localRes.priceMax,
          excludeIds: localRes.excludeIds,
          lastCandidates: localRes.candidates,
        });
      } finally {
        setSearching(false);
      }
      return;
    }

    setMessages((prev) => [
      ...prev,
      { role: "user", text: clean },
      { role: "assistant", text: localRes.text, fields: localRes.fields, candidates: localRes.candidates },
    ]);
    setChatCtx({
      theme: localRes.theme,
      priceMax: localRes.priceMax,
      excludeIds: localRes.excludeIds,
      lastCandidates: localRes.candidates,
    });
  };

  const confirmSingle = (c: CandidateItem) => {
    const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const newTask: IntakeTask = {
      id: `NEW-${Date.now().toString().slice(-4)}`,
      source: c.is_live ? "SHEIN联网" : "对话找品",
      title: c.title,
      theme: c.theme,
      stores: [...targetStores],
      stage: "合规预检",
      human_node: "自动审批",
      risk: "low",
      note: c.match_reason || "主题匹配通过",
      created_at: now,
      price_yuan: c.price_yuan || undefined,
      image_file: c.image_file || "E33_新年烟花.jpg",
      image_url: c.image_url || undefined,
    };
    // 「是这个」与「勾选」状态互不干扰：不清空 pickedIds
    onCreateTasks([newTask]);
  };

  const confirmPicked = (candidates: CandidateItem[]) => {
    const cands = candidates.filter((c) => pickedIds.includes(c.id));
    if (!cands.length) return;
    const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const stamp = Date.now().toString().slice(-4);
    const newTasks: IntakeTask[] = cands.map((c, idx) => ({
      id: `NEW-${stamp}-${idx + 1}`,
      source: c.is_live ? "SHEIN联网" : "对话找品",
      title: c.title,
      theme: c.theme,
      stores: [...targetStores],
      stage: "合规预检",
      human_node: "自动审批",
      risk: "low",
      note: c.match_reason || "主题匹配通过",
      created_at: now,
      price_yuan: c.price_yuan || undefined,
      image_file: c.image_file || "E33_新年烟花.jpg",
      image_url: c.image_url || undefined,
    }));
    setPickedIds((prev) => prev.filter((id) => !cands.some((c) => c.id === id)));
    onCreateTasks(newTasks);
  };

  const submitUpload = () => {
    const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const missing = [!upTitle.trim() && "标题缺失", !upMaterial.trim() && "材质缺失", !upSize.trim() && "尺寸缺失"].filter(Boolean);
    const draftTask: IntakeTask = {
      id: `NEW-${Date.now().toString().slice(-4)}`,
      source: "上传设计",
      title: upTitle.trim() || "未命名设计",
      theme: "日常",
      stores: [...targetStores],
      stage: "合规预检",
      human_node: "选品确认",
      risk: missing.length ? "medium" : "low",
      note: missing.length ? `待补充：${missing.join("、")}` : "规则校验通过",
      created_at: now,
      material: upMaterial.trim() || undefined,
      size: upSize.trim() || undefined,
      image_url: upPreview || undefined,
    };
    const comp = executeComplianceCheck(draftTask, complianceRules);
    if (!comp.ok) {
      draftTask.risk = "high";
      draftTask.note = comp.reason;
      setUpTip({ text: `合规预检预警：${comp.reason}`, cls: "r" });
    } else if (missing.length > 0 || comp.holdReason) {
      draftTask.risk = "medium";
      draftTask.note = comp.holdReason || draftTask.note;
      setUpTip({ text: `已入列（${draftTask.note}）`, cls: "a" });
    } else {
      setUpTip({ text: `已入列至 ${targetStores.length === 6 ? "全部6店" : targetStores.join("、")}`, cls: "g" });
    }
    onCreateTasks([draftTask]);
    setUpTitle("");
    setUpPreview(null);
  };

  return (
    <div className="fade-in">
      <h1 className="hero-title">
        说需求，<span className="hero-grad">自动选品上架</span>。
      </h1>
      <div className="pill-row">
        <span className="badge b">{shops.length} 个店铺</span>
        <span className="badge g">选品 → 合规 → 类目 → SKU → 定价 → 文案 → 审批 → 待上架 → 人工确认后自动上架</span>
      </div>

      {/* Enlarged conversational intake */}
      <div className="glass entry-card">
        <div className="entry-head">
          <h2>
            上新入口 <span style={{ fontWeight: 300, color: "var(--sub)" }}>/ 新任务</span>
          </h2>
          <div className="seg-toggle">
            <button className={entryMode === "find" ? "active" : ""} onClick={() => setEntryMode("find")}>对话找品</button>
            <button className={entryMode === "upload" ? "active" : ""} onClick={() => setEntryMode("upload")}>上传设计</button>
          </div>
          {entryMode === "find" && (
            <div className="seg-toggle" style={{ marginLeft: 0 }}>
              <button className={searchSource === "live" ? "active" : ""} onClick={() => setSearchSource("live")}>联网搜 SHEIN</button>
              <button className={searchSource === "demo" ? "active" : ""} onClick={() => setSearchSource("demo")}>演示候选池</button>
            </div>
          )}
          {messages.length > 0 && entryMode === "find" && (
            <button className="btn ghost" onClick={() => { setMessages([]); setChatCtx({ theme: null, priceMax: null, excludeIds: [], lastCandidates: [] }); }}>
              清空重来
            </button>
          )}
        </div>

        {entryMode === "find" ? (
          <>
            {messages.length > 0 && (
              <div className="chat-log">
                {messages.map((m, i) => (
                  <div key={i} className={`msg ${m.role}`}>
                    {m.role === "assistant" && <div className="msg-avatar">AI</div>}
                    <div className="msg-bubble">
                      <div>{m.text}</div>
                      {m.fields && m.fields.length > 0 && (
                        <div className="pill-row" style={{ marginTop: 8 }}>
                          <span className="badge n">结构化提取</span>
                          {m.fields.map(([k, v]) => (
                            <span key={k} className="badge b">{k}：{v}</span>
                          ))}
                        </div>
                      )}
                      {m.candidates && m.candidates.length > 0 && (
                        <>
                          <div className="pill-row" style={{ marginTop: 10 }}>
                            <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--sub)" }}>上架店铺：</span>
                            <button
                              type="button"
                              className={`pick-chip${storeSelectMode === "single" ? " active" : ""}`}
                              onClick={() => {
                                setStoreSelectMode("single");
                                setTargetStores((p) => [p[0] || ALL_STORES[0]]);
                              }}
                            >
                              单选
                            </button>
                            <button
                              type="button"
                              className={`pick-chip${storeSelectMode === "multi" ? " active" : ""}`}
                              onClick={() => setStoreSelectMode("multi")}
                            >
                              多选
                            </button>
                            {ALL_STORES.map((sid) => (
                              <button
                                key={sid}
                                type="button"
                                className={`pick-chip${targetStores.includes(sid) ? " active" : ""}`}
                                onClick={() => toggleStore(sid)}
                              >
                                {sid}
                              </button>
                            ))}
                            <button
                              type="button"
                              className={`pick-chip${targetStores.length === 6 ? " active" : ""}`}
                              onClick={() => {
                                setStoreSelectMode("multi");
                                setTargetStores([...ALL_STORES]);
                              }}
                            >
                              全部6店
                            </button>
                          </div>
                          <div className="cand-grid">
                            {m.candidates.map((c) => {
                              const picked = pickedIds.includes(c.id);
                              const imgSrc = c.image_url || (c.image_file ? `/demo_images/${c.image_file}` : "/demo_images/E33_新年烟花.jpg");
                              return (
                                <div
                                  key={c.id}
                                  role="button"
                                  tabIndex={0}
                                  className={`cand-card${picked ? " picked" : ""}`}
                                  style={{ cursor: "pointer" }}
                                  aria-label={`查看候选 ${c.title} 详情`}
                                  onClick={() => {
                                    const price = c.price_yuan && c.price_yuan > 0 ? c.price_yuan : undefined;
                                    const costCents = price ? Math.round((price * 100) / 2.2) : undefined;
                                    onInspectProduct({
                                      id: c.id,
                                      group: "candidate",
                                      expected: "pass",
                                      decision: "pass",
                                      risk_level: "low",
                                      stage: "selection",
                                      stage_label: "选品候选",
                                      status_label: "候选商品",
                                      risk_badge: "低风险",
                                      reason: c.match_reason || "来自对话找品候选，确认上新后将进入合规预检与人工审批。",
                                      theme: c.theme || "通用",
                                      style: c.source,
                                      size: "150x210cm",
                                      material: "涤纶",
                                      cost_cents: costCents,
                                      image_file: c.image_file || "E33_新年烟花.jpg",
                                      image_url: c.image_url || undefined,
                                      package: {
                                        title: c.title,
                                        activity_price: price,
                                        activity_price_is_placeholder: Boolean(c.price_estimated),
                                        activity_price_note: c.price_estimated ? "待核价，确认上新后进入定价核验" : undefined,
                                      },
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      (e.currentTarget as HTMLDivElement).click();
                                    }
                                  }}
                                >
                                  <img src={imgSrc} alt={c.title} onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/demo_images/E33_新年烟花.jpg"; }} />
                                  <div style={{ fontWeight: 800, marginTop: 8, fontSize: 14, display: "flex", alignItems: "baseline", gap: 6, justifyContent: "space-between" }}>
                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</span>
                                    <span style={{ fontFamily: "var(--num)", color: "var(--blue)", flex: "0 0 auto" }}>
                                      {c.price_estimated ? "待核价" : `¥${c.price_yuan}`}
                                    </span>
                                  </div>
                                  <div className="pill-row" style={{ marginTop: 4 }}>
                                    <span className={`badge ${c.is_live ? "b" : "n"}`} style={{ fontSize: 10.5, padding: "1px 7px" }}>
                                      {c.source}
                                    </span>
                                    {c.url && (
                                      <a
                                        href={c.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        style={{ fontSize: 11.5, fontWeight: 700, color: "var(--blue)", textDecoration: "none" }}
                                      >
                                        查看原页 ↗
                                      </a>
                                    )}
                                  </div>
                                  <div style={{ fontSize: 12, color: "var(--sub)", margin: "4px 0 8px", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                                    {c.match_reason}
                                  </div>
                                  <div className="pill-row">
                                    <button
                                      type="button"
                                      className="btn primary"
                                      style={{ flex: 1, padding: "7px 12px" }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        confirmSingle(c);
                                      }}
                                    >
                                      是这个
                                    </button>
                                    <button
                                      type="button"
                                      className={`btn ${picked ? "primary" : "ghost"}`}
                                      style={{ padding: "7px 12px", background: picked ? "linear-gradient(120deg,#1d9e57,#16a34a)" : undefined }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPickedIds((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]));
                                      }}
                                    >
                                      {picked ? "✓ 已勾" : "勾选"}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {m.candidates.some((c) => pickedIds.includes(c.id)) && (
                            <div style={{ marginTop: 12 }}>
                              <button
                                type="button"
                                className="btn primary"
                                onClick={() => confirmPicked(m.candidates!)}
                              >
                                已选 {m.candidates.filter((c) => pickedIds.includes(c.id)).length} 款，确认上架 →
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pill-row" style={{ marginBottom: 10 }}>
              {[
                ["新年 · 30元以内", "适合新年的背景布，30元以内"],
                ["圣诞节 · 30元以内 · 雪景", "圣诞节背景布，30元以内，要雪景"],
                ["万圣节 · 30元以内", "万圣节背景布，30元以内"],
              ].map(([lbl, q]) => (
                <button key={lbl} className="pick-chip" onClick={() => sendQuery(q)}>{lbl}</button>
              ))}
            </div>
            <form
              className="chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                sendQuery(input);
              }}
            >
              <input
                className="text-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="描述你想上新的背景布，如：过年拍照用的红色背景，30元以内"
              />
              <button type="submit" className="btn primary" style={{ padding: "12px 28px" }} disabled={searching}>
                {searching ? "检索中…" : "发送"}
              </button>
            </form>
          </>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 16 }}>
            <label
              style={{
                border: "1.5px dashed rgba(91,91,214,.45)",
                borderRadius: 18,
                minHeight: 150,
                display: "grid",
                placeItems: "center",
                background: "rgba(255,255,255,.6)",
                cursor: "pointer",
                overflow: "hidden",
              }}
            >
              {upPreview ? (
                <img src={upPreview} alt="preview" style={{ width: "100%", height: 180, objectFit: "contain" }} />
              ) : (
                <span style={{ color: "var(--sub)", fontWeight: 700 }}>点击上传设计图（PNG / JPG）</span>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === "string") setUpPreview(reader.result);
                  };
                  reader.readAsDataURL(f);
                }}
              />
            </label>
            <div style={{ display: "grid", gap: 10 }}>
              <input className="text-input rect-input" value={upTitle} onChange={(e) => setUpTitle(e.target.value)} placeholder="商品标题，如：雪夜松林背景布" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <input className="text-input rect-input" value={upMaterial} onChange={(e) => setUpMaterial(e.target.value)} placeholder="材质" />
                <input className="text-input rect-input" value={upSize} onChange={(e) => setUpSize(e.target.value)} placeholder="尺寸，如 150×200 cm" />
              </div>
              <div className="pill-row">
                {ALL_STORES.map((sid) => (
                  <button key={sid} className={`pick-chip${targetStores.includes(sid) ? " active" : ""}`} onClick={() => toggleStore(sid)}>{sid}</button>
                ))}
                <button className="pick-chip" onClick={() => setTargetStores([...ALL_STORES])}>全部6店</button>
              </div>
              <div className="pill-row">
                <button className="btn primary" onClick={submitUpload}>提交上新</button>
                {upTip && <span className={`badge ${upTip.cls}`}>{upTip.text}</span>}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 6 stores horizontal row */}
      <div className="pill-row" style={{ margin: "24px 0 12px" }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
          店铺 <span style={{ fontWeight: 300, color: "var(--sub)" }}>/ {shops.length} 店</span>
        </h2>
        <span className="badge b">已分配 {allocatedTotal} / {shops.reduce((a, s) => a + s.daily_cap, 0)} 款</span>
      </div>
      <div className="stores-row">
        {shops.slice(0, 6).map((s) => (
          <button key={s.id} className="store-mini" onClick={() => onOpenShop(s.id)}>
            <div style={{ fontWeight: 800, fontSize: 15 }}>{s.name}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4, gap: 4 }}>
              <span style={{ fontSize: 11.5, color: "var(--sub)", fontWeight: 700 }}>{s.position}</span>
              <span className={`badge ${s.enabled ? "g" : "n"}`} style={{ fontSize: 10.5, padding: "2px 7px" }}>
                {s.status_label}
              </span>
            </div>
            <div className="snum">
              <CountUp value={s.allocated} />
              <small> /{s.daily_cap}</small>
            </div>
            <div className="bar-track">
              <i style={{ width: `${s.progress_pct}%` }} />
            </div>
          </button>
        ))}
      </div>

      {/* 6-step horizontal pipeline */}
      <div className="glass pipe-card">
        <div className="pill-row" style={{ justifyContent: "space-between" }}>
          <div className="pill-row">
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>上新流水线</h2>
            <span className="badge b">● 运行中</span>
          </div>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: "var(--sub)" }}>
            处置进度 <b style={{ color: "var(--blue)", fontFamily: "var(--num)", fontSize: 16 }}>{doneCount}/{total}</b>
          </span>
        </div>
        <div className="pipe-bar">
          <i style={{ width: `${progPct}%` }} />
        </div>
        <div className="pipe-steps">
          {[
            { key: "选品", cls: "done", icon: "✓", title: "选品", sub: `${total} 款`, tone: "" },
            { key: "合规", cls: "done", icon: "✓", title: "合规", sub: `拦截 ${counts.blocked}`, tone: "var(--red)" },
            { key: "类目", cls: "done", icon: "✓", title: "类目", sub: `${total - counts.blocked} 款`, tone: "" },
            { key: "定价", cls: "done", icon: "✓", title: "定价", sub: `${total - counts.blocked} 款`, tone: "" },
            { key: "审批", cls: counts.held ? "now" : "done", icon: counts.held ? "5" : "✓", title: "审批", sub: `待人工 ${counts.held}`, tone: "var(--amber)" },
            { key: "待上架", cls: "part", icon: "6", title: "待上架", sub: `待上架 ${counts.exported}`, tone: "var(--green)" },
          ].map((st) => {
            const active = pipeFilter === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => setPipeFilter((p) => (p === st.key ? null : st.key))}
                style={{
                  background: active ? "rgba(91,91,214,.09)" : "transparent",
                  border: active ? "1.5px solid rgba(91,91,214,.55)" : "1.5px solid transparent",
                  borderRadius: 16,
                  padding: "8px 4px",
                  transition: "all 0.2s",
                }}
              >
                <div className={`pipe-node ${st.cls}`}>{st.icon}</div>
                <div style={{ fontWeight: 800, fontSize: 14, marginTop: 8 }}>{st.title}</div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: st.tone || "var(--sub)", marginTop: 2 }}>{st.sub}</div>
              </button>
            );
          })}
        </div>
        {pipeFilter && (
          <ProductMiniGrid
            title={`流水线 · ${pipeFilter}`}
            items={
              pipeFilter === "选品"
                ? items
                : pipeFilter === "合规"
                ? items.filter((i) => i.decision === "block")
                : pipeFilter === "审批"
                ? items.filter((i) => i.decision === "hold")
                : pipeFilter === "待上架"
                ? items.filter((i) => i.decision === "pass")
                : items.filter((i) => i.decision !== "block")
            }
            onClose={() => setPipeFilter(null)}
            onInspectProduct={onInspectProduct}
          />
        )}
      </div>

      {/* Lower grid: Todo + Today results */}
      <div className="home-grid">
        <div className="glass" style={{ padding: 22 }}>
          <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
            <div className="pill-row">
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>待人工待办</h2>
              <span className="badge a">{counts.held} 款待审批</span>
            </div>
            {hasDecisions && (
              <button className="btn ghost" style={{ padding: "6px 14px", fontSize: 12.5 }} onClick={onResetApprovals}>
                重置恢复基线
              </button>
            )}
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {heldItems.length === 0 ? (
              <span className="badge g">当前待人工已全部处理</span>
            ) : (
              heldItems.map((it) => (
                <div
                  key={it.id}
                  role="button"
                  tabIndex={0}
                  className="todo-row approval-row-click"
                  aria-label={`查看 ${it.id} 商品详情`}
                  onClick={() => onInspectProduct(it)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onInspectProduct(it);
                    }
                  }}
                >
                  <img src={it.image_url || `/demo_images/${it.image_file}`} alt={it.id} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>
                      {it.id} · {it.stage_label} · {it.theme}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--sub)", marginTop: 2 }}>{it.reason}</div>
                  </div>
                  <button
                    type="button"
                    className="btn primary"
                    style={{ padding: "7px 14px" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onApprove(it.id, "通过");
                    }}
                  >
                    放行
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: "7px 14px" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onApprove(it.id, "驳回");
                    }}
                  >
                    拦截
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="glass" style={{ padding: 22 }}>
          <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 800 }}>今日成果</h2>
          <div className="today-metrics" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <button
              type="button"
              className={`today-tile-btn${todayFilter === "pass" ? " active" : ""}`}
              onClick={() => setTodayFilter((p) => (p === "pass" ? null : "pass"))}
            >
              <div className="tv" style={{ color: "var(--green)" }}><CountUp value={counts.exported} /></div>
              <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 800, marginTop: 4 }}>待上架</div>
            </button>
            <button
              type="button"
              className={`today-tile-btn${todayFilter === "block" ? " active" : ""}`}
              onClick={() => setTodayFilter((p) => (p === "block" ? null : "block"))}
            >
              <div className="tv" style={{ color: "var(--red)" }}><CountUp value={counts.blocked} /></div>
              <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 800, marginTop: 4 }}>拦截侵权</div>
            </button>
            <button
              type="button"
              className={`today-tile-btn${todayFilter === "hold" ? " active" : ""}`}
              onClick={() => setTodayFilter((p) => (p === "hold" ? null : "hold"))}
            >
              <div className="tv" style={{ color: "var(--amber)" }}><CountUp value={counts.held} /></div>
              <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 800, marginTop: 4 }}>待人工</div>
            </button>
            <button
              type="button"
              className={`today-tile-btn${todayFilter === "season" ? " active" : ""}`}
              onClick={() => setTodayFilter((p) => (p === "season" ? null : "season"))}
            >
              <div className="tv" style={{ color: "#2563eb" }}><CountUp value={seasonPool} /></div>
              <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 800, marginTop: 4 }}>季节待上架</div>
            </button>
            {published > 0 && (
              <div className="today-tile" style={{ gridColumn: "1 / -1", border: "1.5px solid rgba(91,91,214,.35)", background: "rgba(238,234,255,.55)" }}>
                <div className="tv" style={{ color: "var(--blue)" }}><CountUp value={published} /></div>
                <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 800, marginTop: 4 }}>已上架</div>
              </div>
            )}
          </div>
          {todayFilter && (
            <ProductMiniGrid
              title={`今日成果 · ${
                todayFilter === "pass"
                  ? "待上架"
                  : todayFilter === "block"
                  ? "拦截侵权"
                  : todayFilter === "season"
                  ? "季节待上架"
                  : "待人工"
              }`}
              items={
                todayFilter === "season"
                  ? items.filter((i) => Boolean(i.in_season_pool))
                  : todayFilter === "hold"
                  ? items.filter((i) => i.decision === "hold" && !i.in_season_pool)
                  : items.filter((i) => i.decision === todayFilter)
              }
              onClose={() => setTodayFilter(null)}
              onInspectProduct={onInspectProduct}
            />
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", marginTop: 18, paddingTop: 18, borderTop: "1px solid var(--line-soft)" }}>
            <Donut blocked={counts.blocked} exported={counts.exported} published={published} held={counts.held} seasonPool={seasonPool} />
            <div style={{ flex: 1, minWidth: 160, display: "grid", gap: 4 }}>
              {[
                { key: "block" as const, label: "已拦截", val: counts.blocked, color: "#e03a2f" },
                { key: "pass" as const, label: "待上架", val: counts.exported, color: "#1d9e57" },
                ...(published > 0 ? [{ key: "pass" as const, label: "已上架", val: published, color: "#5b5bd6" }] : []),
                { key: "hold" as const, label: "待人工", val: counts.held, color: "#e8a33d" },
                { key: "season" as const, label: "季节待上架", val: seasonPool, color: "#60a5fa" },
              ].map((row) => (
                <button key={row.label} className="legend-btn" onClick={() => onJumpFilter(row.key)}>
                  <i style={{ width: 10, height: 10, borderRadius: 3, background: row.color, display: "inline-block" }} />
                  <span>{row.label}</span>
                  <b style={{ marginLeft: "auto", fontFamily: "var(--num)" }}>{row.val}</b>
                  <span style={{ color: "var(--faint)", width: 38, textAlign: "right", fontFamily: "var(--num)" }}>
                    {total ? Math.round((100 * row.val) / total) : 0}%
                  </span>
                  <span style={{ color: "var(--faint)" }}>→</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
