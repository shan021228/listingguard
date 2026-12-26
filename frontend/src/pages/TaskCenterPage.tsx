import { useMemo, useState } from "react";
import { ALL_STORES } from "../data/intake";
import type { IntakeTask, ProductItem } from "../types";

import type { StorePublishEntry } from "../components/PublishModal";
import type { SheinPlatformMapping } from "../shein/types";

type ColKey = "人工审批" | "季节待上架" | "待上架" | "已上架" | "已拦截";

const COL_LABEL: Record<ColKey, string> = {
  人工审批: "人工审批",
  季节待上架: "季节待上架池",
  待上架: "待上架",
  已上架: "已上架",
  已拦截: "已拦截",
};

interface KanbanCard {
  id: string;
  col: ColKey;
  theme: string;
  store: string;
  image_file: string;
  image_url?: string;
  statusText: string;
  statusCls: "g" | "r" | "a" | "b";
  dwell: string;
  stuck: boolean;
  reason: string;
  isHold: boolean;
  isIntake?: boolean;
  intakeId?: string;
  stageLabel: string;
  title?: string;
  priceYuan?: number;
  stores?: string[];
  autoApproved?: boolean;
  userEdited?: boolean;
}

interface Props {
  items: ProductItem[];
  intakeTasks: IntakeTask[];
  counts: { exported: number; blocked: number; held: number; seasonPool?: number };
  publishedMap?: Record<string, never>;
  publishEntries?: Record<string, StorePublishEntry>;
  assignments?: Array<Record<string, string | number>>;
  sheinMappings?: Record<string, SheinPlatformMapping>;
  highlightedIds?: string[];
  onClearHighlight?: () => void;
  onGoApproval: () => void;
  onRequestPublish?: (items: ProductItem[]) => void;
  onAdvanceIntake: (id: string) => void;
  onUpdateIntake?: (id: string, patch: Partial<Pick<IntakeTask, "title" | "price_yuan" | "stores" | "stage">>) => void;
  onOpenShop?: (shopId: string) => void;
  onInspectProduct: (item: ProductItem, opts?: { allowPublish?: boolean }) => void;
}

function dwellFor(item: ProductItem, idx: number): string {
  if (item.decision === "hold") {
    return item.stage === "season_window" ? "5h 12m" : item.stage === "material_missing" ? "3h 40m" : "1h 18m";
  }
  if (item.decision === "block") return `${12 + (idx % 9) * 3}m`;
  return `${20 + (idx % 7) * 5}m`;
}

export function TaskCenterPage({ items, intakeTasks, counts, publishEntries = {}, assignments = [], sheinMappings = {}, highlightedIds = [], onClearHighlight, onGoApproval, onRequestPublish, onUpdateIntake, onOpenShop, onInspectProduct }: Props) {
  const [sheinFilter, setSheinFilter] = useState<"all" | "auditing" | "rejected">("all");
  const [storeFilter, setStoreFilter] = useState<string>("全部店铺");
  const [stageFilter, setStageFilter] = useState<"全部" | ColKey>("全部");
  const [onlyStuck, setOnlyStuck] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [hideEmptyCols, setHideEmptyCols] = useState(false);
  const [compactCols, setCompactCols] = useState(false);
  const [selected, setSelected] = useState<KanbanCard | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editStage, setEditStage] = useState<IntakeTask["stage"]>("待上架");
  const [editStores, setEditStores] = useState<string[]>([]);

  const openCard = (card: KanbanCard) => {
    setSelected(card);
    if (card.isIntake) {
      setEditTitle(card.title || card.id);
      setEditPrice(card.priceYuan ? String(card.priceYuan) : "28");
      setEditStage(card.col === "已拦截" ? "已拦截" : card.col === "人工审批" ? "人工审批" : "待上架");
      setEditStores(card.stores && card.stores.length ? [...card.stores] : [...ALL_STORES]);
    }
  };

  const cards = useMemo<KanbanCard[]>(() => {
    const intakeMap = new Map(intakeTasks.map((t) => [t.id, t]));
    const assignedStoreMap = new Map<string, string[]>();
    assignments.forEach((a) => {
      const pid = String(a["商品编号"] || "");
      const s = String(a["店铺"] || "");
      if (!pid || !s) return;
      const arr = assignedStoreMap.get(pid) ?? [];
      if (!arr.includes(s)) arr.push(s);
      assignedStoreMap.set(pid, arr);
    });
    return items.map((it, idx) => {
      const intake = intakeMap.get(it.id);
      const assigned = assignedStoreMap.get(it.id);
      const store = intake?.stores?.length
        ? intake.stores.length === 6
          ? "全部6店"
          : intake.stores.join("、")
        : assigned?.length
        ? assigned.length === 6
          ? "全部6店"
          : assigned.join("、")
        : "未指定店铺";
      const pubCnt = ALL_STORES.filter((s) => publishEntries[`${it.id}__${s}`]?.status === "published").length;
      const ingCnt = ALL_STORES.filter((s) => publishEntries[`${it.id}__${s}`]?.status === "publishing").length;
      const failCnt = ALL_STORES.filter((s) => publishEntries[`${it.id}__${s}`]?.status === "failed").length;

      let col: ColKey = "待上架";
      let statusText = "待上架";
      let statusCls: "g" | "r" | "a" | "b" = "g";
      let stuck = false;

      if (it.decision === "block") {
        col = "已拦截";
        statusText = "已拦截";
        statusCls = "r";
      } else if (it.in_season_pool) {
        col = "季节待上架";
        statusText = it.season_assessment ? `${it.season_assessment.prepWindowLabel}评估` : "暂缓";
        statusCls = "b";
        stuck = false;
      } else if (it.decision === "hold") {
        col = "人工审批";
        statusText = "待人工";
        statusCls = "a";
        stuck = it.stage === "material_missing" || it.stage === "size_unit" || it.stage === "season_window";
      } else if (pubCnt > 0 || intake?.stage === "已上架") {
        // 已人工确认上架 → 迁出「待上架」列进入「已上架」
        col = "已上架";
        statusText = pubCnt > 0 ? `已上架 ${pubCnt}/6 店` : "已上架";
        statusCls = "g";
      } else if (ingCnt > 0) {
        col = "待上架";
        statusText = "上架中";
        statusCls = "b";
      } else if (failCnt > 0) {
        col = "待上架";
        statusText = "上架失败";
        statusCls = "r";
      }

      return {
        id: it.id,
        col,
        theme: it.theme || "—",
        store,
        image_file: it.image_file,
        image_url: it.image_url,
        statusText,
        statusCls,
        dwell: intake ? "刚刚" : dwellFor(it, idx),
        stuck,
        reason: it.reason || "已通过全部合规检查，待人工确认上架。",
        isHold: it.decision === "hold" && !it.in_season_pool,
        isIntake: Boolean(intake),
        intakeId: intake?.id,
        stageLabel: col,
        title: intake?.title || it.package?.title,
        priceYuan: intake?.price_yuan,
        stores: intake?.stores,
        autoApproved: intake?.auto_approved,
        userEdited: intake?.user_edited,
      };
    });
  }, [items, intakeTasks, publishEntries, assignments]);

  const auditingIds = useMemo(() => {
    const s = new Set<string>();
    Object.values(sheinMappings).forEach((m) => {
      if (m.publishStatus === "auditing" || m.publishStatus === "confirming") s.add(m.localProductId);
    });
    return s;
  }, [sheinMappings]);

  const rejectedIds = useMemo(() => {
    const s = new Set<string>();
    Object.values(sheinMappings).forEach((m) => {
      if (m.publishStatus === "rejected") s.add(m.localProductId);
    });
    return s;
  }, [sheinMappings]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((c) => {
      if (storeFilter !== "全部店铺" && !c.store.includes(storeFilter) && c.store !== "全部6店") return false;
      if (stageFilter !== "全部" && c.col !== stageFilter) return false;
      if (onlyStuck && !c.stuck) return false;
      if (sheinFilter === "auditing" && !auditingIds.has(c.id)) return false;
      if (sheinFilter === "rejected" && !rejectedIds.has(c.id)) return false;
      if (q) {
        const hay = `${c.id} ${c.theme} ${c.title || ""} ${c.reason} ${c.store}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cards, storeFilter, stageFilter, onlyStuck, sheinFilter, auditingIds, rejectedIds, searchQuery]);

  const inProgressCount = counts.held;
  const readyCount = cards.filter((c) => c.col === "待上架").length;
  const publishedCount = cards.filter((c) => c.col === "已上架").length;
  const stuckCount = items.filter(
    (it) =>
      it.decision === "hold" &&
      !it.in_season_pool &&
      (it.stage === "material_missing" || it.stage === "size_unit" || it.stage === "season_window")
  ).length;

  return (
    <div className="fade-in">
      <h1 className="page-title">任务中心</h1>

      {/* 顶部紧凑汇总条：可点击筛选（再点取消） */}
      <div className="glass tc-summary-strip">
        <button
          type="button"
          className={`tc-sum-btn${stageFilter === "人工审批" && !onlyStuck ? " active" : ""}`}
          onClick={() => {
            setOnlyStuck(false);
            setStageFilter((p) => (p === "人工审批" && !onlyStuck ? "全部" : "人工审批"));
          }}
        >
          <span className="tc-sum-val" style={{ color: "var(--blue)" }}>{inProgressCount}</span>
          <span className="tc-sum-lbl">进行中</span>
        </button>
        <div className="tc-sum-sep" />
        <button
          type="button"
          className={`tc-sum-btn${stageFilter === "待上架" ? " active" : ""}`}
          onClick={() => {
            setOnlyStuck(false);
            setStageFilter((p) => (p === "待上架" ? "全部" : "待上架"));
          }}
        >
          <span className="tc-sum-val" style={{ color: "var(--green)" }}>{readyCount}</span>
          <span className="tc-sum-lbl">待上架</span>
        </button>
        <div className="tc-sum-sep" />
        <button
          type="button"
          className={`tc-sum-btn${stageFilter === "已上架" ? " active" : ""}`}
          onClick={() => {
            setOnlyStuck(false);
            setStageFilter((p) => (p === "已上架" ? "全部" : "已上架"));
          }}
        >
          <span className="tc-sum-val" style={{ color: "var(--blue)" }}>{publishedCount}</span>
          <span className="tc-sum-lbl">已上架</span>
        </button>
        <div className="tc-sum-sep" />
        <button
          type="button"
          className={`tc-sum-btn${stageFilter === "已拦截" ? " active" : ""}`}
          onClick={() => {
            setOnlyStuck(false);
            setStageFilter((p) => (p === "已拦截" ? "全部" : "已拦截"));
          }}
        >
          <span className="tc-sum-val" style={{ color: "var(--red)" }}>{counts.blocked}</span>
          <span className="tc-sum-lbl">已拦截</span>
        </button>
        <div className="tc-sum-sep" />
        <button
          type="button"
          className={`tc-sum-btn${stageFilter === "季节待上架" ? " active" : ""}`}
          onClick={() => {
            setOnlyStuck(false);
            setStageFilter((p) => (p === "季节待上架" ? "全部" : "季节待上架"));
          }}
        >
          <span className="tc-sum-val" style={{ color: "#2563eb" }}>{counts.seasonPool ?? 0}</span>
          <span className="tc-sum-lbl">季节待上架池</span>
        </button>
        <div className="tc-sum-sep" />
        <button
          type="button"
          className={`tc-sum-btn${onlyStuck ? " active" : ""}`}
          onClick={() => {
            setStageFilter("全部");
            setOnlyStuck((p) => !p);
          }}
        >
          <span className="tc-sum-val" style={{ color: "var(--amber)" }}>{stuckCount}</span>
          <span className="tc-sum-lbl">卡住</span>
        </button>
        <div className="tc-sum-total">
          合计 <b>{inProgressCount + readyCount + publishedCount + counts.blocked + (counts.seasonPool ?? 0)}</b> 款
        </div>
      </div>

      {/* 折叠流程进度条：选品 / 合规预检 / 类目属性 / 定价打勾，人工审批高亮 */}
      <div className="glass tc-flow-bar">
        {[
          { label: "选品", state: "done", col: null as ColKey | null },
          { label: "合规预检", state: "done", col: null as ColKey | null },
          { label: "类目属性", state: "done", col: null as ColKey | null },
          { label: "定价", state: "done", col: null as ColKey | null },
          { label: `人工审批 (${counts.held})`, state: "now", col: "人工审批" as ColKey },
          { label: `季节待上架 (${counts.seasonPool ?? 0})`, state: "end-g", col: "季节待上架" as ColKey },
          { label: `待上架 (${readyCount})`, state: "end-g", col: "待上架" as ColKey },
          { label: `已上架 (${publishedCount})`, state: "done", col: "已上架" as ColKey },
          { label: `已拦截 (${counts.blocked})`, state: "end-r", col: "已拦截" as ColKey },
        ].map((st, idx, arr) => (
          <div key={st.label} className="tc-flow-item">
            {st.col ? (
              <button
                type="button"
                className={`tc-flow-pill ${st.state}`}
                style={{ cursor: "pointer", border: stageFilter === st.col ? "1.5px solid var(--blue)" : "none" }}
                onClick={() => {
                  setOnlyStuck(false);
                  setStageFilter((p) => (p === st.col ? "全部" : st.col!));
                }}
              >
                {st.state === "done" ? "✓ " : st.state === "now" ? "● " : ""}
                {st.label}
              </button>
            ) : (
              <span className={`tc-flow-pill ${st.state}`}>
                {st.state === "done" ? "✓ " : st.state === "now" ? "● " : ""}
                {st.label}
              </span>
            )}
            {idx < arr.length - 1 && <span className="tc-flow-arrow">→</span>}
          </div>
        ))}
      </div>

      {/* 一行筛选：搜索 + 店铺下拉 + 阶段分段 + 视图开关 + 显示款数 */}
      <div className="glass tc-filter-bar">
        <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
          <input
            type="text"
            className="text-input rect-input"
            style={{ width: 190, padding: "6px 26px 6px 10px", fontSize: 12.5 }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜款号 / 主题 / 标题…"
            aria-label="搜索任务"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="清空搜索"
              style={{ position: "absolute", right: 6, border: 0, background: "transparent", cursor: "pointer", color: "var(--sub)", fontSize: 12, fontWeight: 800 }}
            >
              ✕
            </button>
          )}
        </div>

        <select
          className="tc-select"
          value={storeFilter}
          onChange={(e) => setStoreFilter(e.target.value)}
          aria-label="按店铺筛选"
        >
          <option value="全部店铺">全部店铺</option>
          {ALL_STORES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <div className="seg-toggle" style={{ marginLeft: 0 }}>
          {(["全部", "人工审批", "季节待上架", "待上架", "已上架", "已拦截"] as const).map((st) => (
            <button
              key={st}
              className={stageFilter === st ? "active" : ""}
              onClick={() => setStageFilter(st)}
            >
              {st === "全部" ? "全部" : COL_LABEL[st]}
            </button>
          ))}
        </div>

        <div className="pill-row" style={{ gap: 6 }}>
          <button
            type="button"
            className={`pick-chip${sheinFilter === "auditing" ? " active" : ""}`}
            onClick={() => setSheinFilter((p) => (p === "auditing" ? "all" : "auditing"))}
          >
            平台审核中 {auditingIds.size}
          </button>
          <button
            type="button"
            className={`pick-chip${sheinFilter === "rejected" ? " active" : ""}`}
            onClick={() => setSheinFilter((p) => (p === "rejected" ? "all" : "rejected"))}
          >
            已驳回待修复 {rejectedIds.size}
          </button>
          <button
            type="button"
            className={`pick-chip${compactCols ? " active" : ""}`}
            onClick={() => setCompactCols((p) => !p)}
          >
            {compactCols ? "✓ 紧凑视图" : "紧凑视图"}
          </button>
          <button
            type="button"
            className={`pick-chip${hideEmptyCols ? " active" : ""}`}
            onClick={() => setHideEmptyCols((p) => !p)}
          >
            {hideEmptyCols ? "✓ 隐藏空列" : "隐藏空列"}
          </button>
        </div>

        <span className="tc-count-tag">
          显示 <b>{filtered.length}</b> / {cards.length} 款
          {typeof counts.seasonPool === "number" && counts.seasonPool > 0 && (
            <>（含季节待上架池 {counts.seasonPool} 款）</>
          )}
        </span>
      </div>

      {/* 五列等宽看板（按阶段独立展示，支持紧凑视图与隐藏空列） */}
      {(() => {
        const allCols = [
          { key: "人工审批" as ColKey, color: "#e8a33d" },
          { key: "季节待上架" as ColKey, color: "#60a5fa" },
          { key: "待上架" as ColKey, color: "#129a52" },
          { key: "已上架" as ColKey, color: "#5b5bd6" },
          { key: "已拦截" as ColKey, color: "#e03a2f" },
        ];
        const displayCols = hideEmptyCols
          ? allCols.filter((c) => filtered.some((card) => card.col === c.key))
          : allCols;
        const minColPx = compactCols ? 200 : 276;
        return (
      <div
        className={`tc-board-3${compactCols ? " compact" : ""}`}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, displayCols.length)}, minmax(${minColPx}px, 1fr))` }}
      >
        {displayCols.map((col) => {
          const colCards = filtered.filter((c) => c.col === col.key);
          return (
            <div key={col.key} className="tc-col-3">
              <div className="tc-col-head" style={{ width: "100%", display: "flex", alignItems: "center", gap: 7 }}>
                <button
                  type="button"
                  style={{ flex: 1, display: "flex", alignItems: "center", gap: 7, border: 0, background: "transparent", cursor: "pointer", padding: 0, textAlign: "left" }}
                  onClick={() => {
                    setOnlyStuck(false);
                    setStageFilter((p) => (p === col.key ? "全部" : col.key));
                  }}
                >
                  <i style={{ background: col.color, width: 9, height: 9, borderRadius: "50%" }} />
                  <b>{COL_LABEL[col.key]}</b>
                  <span style={{ marginLeft: "auto", fontFamily: "var(--num)", fontSize: 12, fontWeight: 800, background: "rgba(90,100,160,.12)", color: "var(--sub)", padding: "2px 9px", borderRadius: 99 }}>{colCards.length}</span>
                </button>
                {col.key === "待上架" && onRequestPublish && (
                  <button
                    type="button"
                    className="btn primary"
                    style={{ padding: "4px 10px", fontSize: 11.5, whiteSpace: "nowrap" }}
                    onClick={() => {
                      const batchItems = colCards
                        .map((c) => items.find((it) => it.id === c.id))
                        .filter((it): it is ProductItem => Boolean(it));
                      onRequestPublish(batchItems);
                    }}
                  >
                    批量上架
                  </button>
                )}
              </div>
              <div className="tc-col-body-3">
                {colCards.length === 0 ? (
                  <div className="tc-empty">当前筛选无任务</div>
                ) : (
                  colCards.map((card) => {
                    const isNew = highlightedIds.includes(card.id);
                    const origItem = items.find((it) => it.id === card.id);
                    const pubCnt = ALL_STORES.filter((s) => publishEntries[`${card.id}__${s}`]?.status === "published").length;
                    const ingCnt = ALL_STORES.filter((s) => publishEntries[`${card.id}__${s}`]?.status === "publishing").length;
                    const canPublish = (col.key === "待上架" || col.key === "已上架") && origItem?.decision === "pass" && pubCnt < 6 && ingCnt === 0 && Boolean(onRequestPublish);
                    return (
                    <button
                      key={card.id}
                      type="button"
                      className={`tc-card-3${card.stuck ? " stuck" : ""}${isNew ? " new-hl" : ""}`}
                      onClick={() => {
                        if (origItem) onInspectProduct(origItem, { allowPublish: true });
                        else openCard(card);
                        if (isNew && onClearHighlight) onClearHighlight();
                      }}
                    >
                      <div className="tc-card-3-top">
                        <img src={card.image_url || `/demo_images/${card.image_file}`} alt={card.id} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="tc-card-row" style={{ marginTop: 0 }}>
                            <span className="tc-code">{card.id}</span>
                            <div className="pill-row" style={{ gap: 4 }}>
                              {isNew && <span className="badge b" style={{ fontSize: 10, padding: "1px 6px" }}>新任务</span>}
                              <span className={`badge ${card.statusCls}`} style={{ fontSize: 11, padding: "2px 8px" }}>
                                {card.statusText}
                              </span>
                            </div>
                          </div>
                          <div className="tc-meta" style={{ marginTop: 6, fontSize: 12.5 }}>
                            {card.theme} · {pubCnt > 0 ? `已上架 ${pubCnt}/6 店` : card.store}
                          </div>
                          <div className="tc-card-row" style={{ marginTop: 4 }}>
                            <span className="tc-dwell">{pubCnt > 0 ? "会话内记录" : `停留 ${card.dwell}`}</span>
                            <div className="pill-row" style={{ gap: 4 }}>
                              {card.isIntake && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="btn ghost"
                                  style={{ padding: "3px 9px", fontSize: 11.5, borderRadius: 99 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCard(card);
                                  }}
                                >
                                  编辑
                                </span>
                              )}
                              {canPublish && origItem && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="btn primary"
                                  style={{ padding: "3px 10px", fontSize: 11.5, borderRadius: 99 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRequestPublish!([origItem]);
                                  }}
                                >
                                  {pubCnt > 0 ? "上架他店" : "自动上架"}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                      {card.stuck && <div className="tc-stuck-why">⚠ {card.reason}</div>}
                    </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
        );
      })()}

      {/* 点卡看处置记录（待人工只跳审批中心，不做决策） */}
      {selected && (
        <div className="scrim" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{selected.id} · 处置记录</h2>
              <button className="btn ghost" onClick={() => setSelected(null)}>✕</button>
            </div>
            <img
              src={selected.image_url || `/demo_images/${selected.image_file}`}
              alt={selected.id}
              style={{ width: "100%", maxHeight: 240, objectFit: "contain", background: "#f6f4fc", borderRadius: 16, marginTop: 12 }}
            />
            <div className="pill-row" style={{ marginTop: 12 }}>
              <span className={`badge ${selected.statusCls}`}>{selected.statusText}</span>
              <span className="badge n">阶段：{selected.col}</span>
              <span className="badge n">主题：{selected.theme}</span>
              <span className="badge n">店铺：{selected.store}</span>
              <span className="badge n">停留：{selected.dwell}</span>
            </div>
            <div className="tl-row" style={{ marginTop: 12 }}>
              <span className={`tl-dot ${selected.statusCls === "r" ? "yellow" : selected.statusCls === "g" ? "green" : "purple"}`} />
              <div>
                <b>当前环节：{selected.stageLabel}</b>
                <div style={{ fontSize: 13.5, color: "var(--sub)", marginTop: 4, lineHeight: 1.6 }}>{selected.reason}</div>
              </div>
            </div>

            {selected.isIntake && selected.intakeId && onUpdateIntake && (
              <div className="glass" style={{ padding: 14, marginTop: 14, background: "rgba(246, 244, 252, 0.72)" }}>
                <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
                  <b style={{ fontSize: 14 }}>最终结果 · 可手动修改</b>
                  {selected.autoApproved && !selected.userEdited && <span className="badge g">自动审批通过</span>}
                  {selected.userEdited && <span className="badge b">已手动调整</span>}
                </div>
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="field-wrap">
                    <label className="field-lbl">商品标题</label>
                    <input className="text-input rect-input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div className="field-wrap">
                      <label className="field-lbl">建议售价 (¥)</label>
                      <input className="text-input rect-input" type="number" min={1} value={editPrice} onChange={(e) => setEditPrice(e.target.value)} />
                    </div>
                    <div className="field-wrap">
                      <label className="field-lbl">最终状态</label>
                      <select className="text-input rect-input" value={editStage} onChange={(e) => setEditStage(e.target.value as IntakeTask["stage"])}>
                        <option value="待上架">待上架（已通过）</option>
                        <option value="已上架">已上架</option>
                        <option value="人工审批">退回人工审批</option>
                        <option value="已拦截">已拦截（下架）</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-wrap">
                    <label className="field-lbl">上架店铺</label>
                    <div className="pill-row">
                      {ALL_STORES.map((sid) => (
                        <button
                          key={sid}
                          type="button"
                          className={`pick-chip${editStores.includes(sid) ? " active" : ""}`}
                          onClick={() =>
                            setEditStores((prev) =>
                              prev.includes(sid) ? (prev.length > 1 ? prev.filter((x) => x !== sid) : prev) : [...prev, sid]
                            )
                          }
                        >
                          {sid}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
              {selected.isIntake && selected.stores && selected.stores.length > 0 && onOpenShop && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    const target = selected.stores![0];
                    setSelected(null);
                    onOpenShop(target);
                  }}
                >
                  去查看 {selected.stores[0]} →
                </button>
              )}
              {selected.isIntake && selected.intakeId && onUpdateIntake && (
                <button
                  className="btn primary"
                  onClick={() => {
                    const target = editStores[0];
                    onUpdateIntake(selected.intakeId!, {
                      title: editTitle.trim() || selected.title,
                      price_yuan: Number(editPrice) || selected.priceYuan,
                      stage: editStage,
                      stores: editStores,
                    });
                    setSelected(null);
                    if (editStage === "待上架" && target && onOpenShop) {
                      onOpenShop(target);
                    }
                  }}
                >
                  {editStage === "待上架" ? "保存并查看店铺 →" : "保存修改"}
                </button>
              )}
              {selected.isHold && !selected.isIntake && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setSelected(null);
                    onGoApproval();
                  }}
                >
                  去审批中心处理 →
                </button>
              )}
              <button className="btn ghost" onClick={() => setSelected(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
