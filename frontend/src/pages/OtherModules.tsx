import { useEffect, useRef, useState } from "react";
import { ProductMiniGrid } from "../components/ProductMiniGrid";
import {
  ProductDetailDrawer,
  type ComplianceCitation,
  type ShopAssignmentRow,
} from "../components/ProductDetailDrawer";
import { LlmApiConfigCard } from "../components/LlmApiConfigCard";
import { exportProductsAsCsv, exportProductsAsJson } from "../utils/exportPackage";
import type { AppSettings, BootstrapData, DemoApprovalRecord, IntakeTask, LlmApiConfig, ProductItem, ShopCard } from "../types";

import type { StorePublishEntry } from "../components/PublishModal";
import { ALL_STORES } from "../data/intake";

function storePublishStats(productId: string, map: Record<string, StorePublishEntry>) {
  let published = 0;
  let publishing = 0;
  let failed = 0;
  ALL_STORES.forEach((s) => {
    const st = map[`${productId}__${s}`]?.status;
    if (st === "published") published += 1;
    else if (st === "publishing") publishing += 1;
    else if (st === "failed") failed += 1;
  });
  return { published, publishing, failed };
}

export function LibraryPage({
  items,
  initialFilter,
  publishEntries = {},
  onRequestPublish,
  onInspectProduct,
}: {
  items: ProductItem[];
  initialFilter: "all" | "pass" | "block" | "hold" | "season";
  publishEntries?: Record<string, StorePublishEntry>;
  onRequestPublish?: (items: ProductItem[]) => void;
  onInspectProduct: (item: ProductItem, opts?: { allowPublish?: boolean }) => void;
}) {
  const [filter, setFilter] = useState<"all" | "pass" | "published" | "block" | "hold" | "season">(initialFilter);
  const [searchQuery, setSearchQuery] = useState("");
  const q = searchQuery.trim().toLowerCase();
  const visible = items.filter((i) => {
    if (q) {
      const hay = `${i.id} ${i.theme} ${i.style} ${i.material} ${i.size} ${i.package?.title || ""} ${i.reason} ${i.stage_label}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filter === "all") return true;
    if (filter === "season") return Boolean(i.in_season_pool);
    const pubCnt = storePublishStats(i.id, publishEntries).published;
    if (filter === "published") return i.decision === "pass" && pubCnt > 0;
    if (filter === "pass") return i.decision === "pass" && pubCnt === 0;
    if (filter === "hold") return i.decision === "hold" && !i.in_season_pool;
    return i.decision === filter;
  });
  const readyCnt = items.filter((i) => i.decision === "pass" && storePublishStats(i.id, publishEntries).published === 0).length;
  const pubCntTotal = items.filter((i) => i.decision === "pass" && storePublishStats(i.id, publishEntries).published > 0).length;
  const blockCntTotal = items.filter((i) => i.decision === "block").length;
  const holdCntTotal = items.filter((i) => i.decision === "hold" && !i.in_season_pool).length;
  const seasonCntTotal = items.filter((i) => Boolean(i.in_season_pool)).length;

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>商品库</h1>
        <div className="pill-row">
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <input
              type="text"
              className="text-input rect-input"
              style={{ width: 200, padding: "6px 26px 6px 10px", fontSize: 12.5 }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜款号 / 主题 / 材质…"
              aria-label="搜索商品库"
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
          {(["all", "pass", "published", "block", "hold", "season"] as const).map((k) => (
            <button key={k} className={`pick-chip${filter === k ? " active" : ""}`} onClick={() => setFilter(k)}>
              {k === "all"
                ? `全部 ${items.length}`
                : k === "pass"
                ? `待上架 ${readyCnt}`
                : k === "published"
                ? `已上架 ${pubCntTotal}`
                : k === "block"
                ? `已拦截 ${blockCntTotal}`
                : k === "hold"
                ? `待人工 ${holdCntTotal}`
                : `季节待上架 ${seasonCntTotal}`}
            </button>
          ))}
          <button
            type="button"
            className="btn ghost"
            style={{ padding: "6px 12px", fontSize: 12.5 }}
            disabled={visible.length === 0}
            onClick={() => exportProductsAsCsv(visible, publishEntries)}
          >
            导出 CSV
          </button>
          <button
            type="button"
            className="btn ghost"
            style={{ padding: "6px 12px", fontSize: 12.5 }}
            disabled={visible.length === 0}
            onClick={() => exportProductsAsJson(visible, publishEntries)}
          >
            导出 JSON
          </button>
          {onRequestPublish && (
            <button
              type="button"
              className="btn primary"
              style={{ padding: "6px 14px", fontSize: 12.5 }}
              onClick={() => onRequestPublish(visible)}
            >
              批量上架
            </button>
          )}
        </div>
      </div>
      <div className="prod-grid">
        {visible.map((it) => {
          const st = storePublishStats(it.id, publishEntries);
          const passBadge =
            st.publishing > 0
              ? `上架中`
              : st.published > 0
              ? `已上架 ${st.published}/6 店`
              : st.failed > 0
              ? `上架失败`
              : "待上架";
          return (
          <button
            key={it.id}
            type="button"
            className={`prod-card ${it.decision}`}
            onClick={() => onInspectProduct(it, { allowPublish: true })}
          >
            <div className="pc-thumb">
              <img src={it.image_url || `/demo_images/${it.image_file}`} alt={it.id} />
            </div>
            <div className="pc-meta">
              <div className="pc-line1">
                <b>{it.id}</b>
                <span className={`badge ${it.in_season_pool ? "b" : it.decision === "pass" ? (st.failed > 0 ? "r" : st.publishing > 0 ? "b" : "g") : it.decision === "block" ? "r" : "a"}`} style={{ fontSize: 11, padding: "2px 9px" }}>
                  {it.in_season_pool ? "季节待上架" : it.decision === "pass" ? passBadge : it.decision === "block" ? "已拦截" : "待人工"}
                </span>
              </div>
              <div className="pc-line2">{it.theme || "通用"} · {it.style || "常规"}</div>
              <div className="pc-line3">{it.decision === "pass" && st.published > 0 ? `已上架 ${st.published}/6 店（会话内记录）` : it.reason || it.stage_label}</div>
            </div>
          </button>
          );
        })}
      </div>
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
                <span className={`badge ${t.stage === "待上架" || t.stage === "已上架" ? "g" : "a"}`}>{t.stage}</span>
                <button className="btn primary" disabled={t.stage === "待上架" || t.stage === "已上架"} onClick={() => onAdvance(t.id)}>
                  {t.stage === "待上架" || t.stage === "已上架" ? "已完成" : "推进阶段"}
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
  intakeTasks = [],
  citations = [],
  assignments = [],
  publishEntries = {},
  batchPassEnabled = true,
  highlightedIds = [],
  onClearHighlight,
  onApprove,
  onBatchApprove,
  onReset,
}: {
  items: ProductItem[];
  counts: { exported: number; published?: number; blocked: number; held: number; seasonPool?: number };
  records: DemoApprovalRecord[];
  intakeTasks?: IntakeTask[];
  citations?: ComplianceCitation[];
  assignments?: ShopAssignmentRow[];
  publishEntries?: Record<string, StorePublishEntry>;
  batchPassEnabled?: boolean;
  highlightedIds?: string[];
  onClearHighlight?: () => void;
  onApprove: (id: string, result: "通过" | "驳回") => void;
  onBatchApprove?: (ids: string[], result: "通过" | "驳回") => void;
  onReset: () => void;
}) {
  const [tab, setTab] = useState<"hold" | "pass" | "block">("hold");
  const [stageFilter, setStageFilter] = useState<string>("全部");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);

  const savedScrollRef = useRef<{ winY: number; listTop: number }>({ winY: 0, listTop: 0 });
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

  const heldAll = items.filter((i) => i.decision === "hold" && !i.in_season_pool);
  const holdStages = Array.from(new Set(heldAll.map((i) => i.stage_label)));
  const held = stageFilter === "全部" ? heldAll : heldAll.filter((i) => i.stage_label === stageFilter);
  const passed = items.filter((i) => i.decision === "pass");
  const blocked = items.filter((i) => i.decision === "block");
  const list = tab === "hold" ? held : tab === "pass" ? passed : blocked;

  const activeHighlightedHoldIds = highlightedIds.filter((id) =>
    heldAll.some((it) => it.id === id)
  );
  const hlSet = new Set(activeHighlightedHoldIds);

  // Auto-focus newly added items from Workbench
  const prevHlKeyRef = useRef<string>("");
  useEffect(() => {
    const key = activeHighlightedHoldIds.join(",");
    if (key && key !== prevHlKeyRef.current) {
      prevHlKeyRef.current = key;
      setTab("hold");
      setStageFilter("全部");
      requestAnimationFrame(() => {
        const firstId = activeHighlightedHoldIds[0];
        const el = rowRefs.current[firstId];
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    } else if (!key) {
      prevHlKeyRef.current = "";
    }
  }, [activeHighlightedHoldIds.join(",")]);

  // If current stageFilter disappears after approvals, reset to 全部 safely
  useEffect(() => {
    if (stageFilter !== "全部" && !holdStages.includes(stageFilter) && heldAll.length === 0) {
      setStageFilter("全部");
    }
  }, [stageFilter, holdStages.join(","), heldAll.length]);

  const scrollToHighlighted = () => {
    setTab("hold");
    setStageFilter("全部");
    requestAnimationFrame(() => {
      const firstId = activeHighlightedHoldIds[0];
      const el = firstId ? rowRefs.current[firstId] : null;
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const openDetail = (id: string) => {
    savedScrollRef.current = {
      winY: window.scrollY,
      listTop: listScrollRef.current?.scrollTop ?? 0,
    };
    setDetailId(id);
  };

  const closeDetail = () => {
    setDetailId(null);
    const { winY, listTop } = savedScrollRef.current;
    requestAnimationFrame(() => {
      window.scrollTo({ top: winY });
      if (listScrollRef.current) listScrollRef.current.scrollTop = listTop;
    });
  };

  const handleApproveFromDrawer = (id: string, result: "通过" | "驳回") => {
    const idx = held.findIndex((x) => x.id === id);
    const nextItem =
      idx >= 0 ? held[idx + 1] ?? held[idx - 1] ?? null : null;
    onApprove(id, result);
    if (nextItem) {
      setDetailId(nextItem.id);
    } else {
      closeDetail();
    }
  };

  const detailItem = detailId ? items.find((i) => i.id === detailId) ?? null : null;
  const detailIntakeTask = detailItem
    ? intakeTasks.find((t) => t.id === detailItem.id) ?? null
    : null;
  const detailRecord = detailItem
    ? records.find((r) => r.product_id === detailItem.id) ?? null
    : null;
  const detailQueueIdx =
    detailItem && detailItem.decision === "hold"
      ? held.findIndex((x) => x.id === detailItem.id)
      : -1;

  const tabTitle =
    tab === "hold"
      ? `待人工审批（${heldAll.length} 款）`
      : tab === "pass"
      ? `已通过 / 待上架（${passed.length} 款）`
      : `已拦截 / 已驳回（${blocked.length} 款）`;

  const currentCategoryLabel = stageFilter === "全部" ? "全部待审批" : stageFilter;

  return (
    <div className="fade-in">
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0 }}>审批中心</h1>
        <button className="btn ghost" disabled={!records.length} onClick={onReset}>重置审批</button>
      </div>

      {activeHighlightedHoldIds.length > 0 && (
        <div className="approval-banner" role="status">
          <span className="badge b">新增待审</span>
          <b style={{ fontSize: 13.5 }}>
            新增 {activeHighlightedHoldIds.length} 款已进入待人工审批
          </b>
          <span style={{ fontSize: 12.5, color: "var(--sub)" }}>
            （{activeHighlightedHoldIds.join("、")}）
          </span>
          <div className="pill-row" style={{ marginLeft: "auto" }}>
            <button type="button" className="btn primary" style={{ padding: "5px 12px", fontSize: 12.5 }} onClick={scrollToHighlighted}>
              定位到新增
            </button>
            {onClearHighlight && (
              <button type="button" className="btn ghost" style={{ padding: "5px 12px", fontSize: 12.5 }} onClick={onClearHighlight}>
                知道了
              </button>
            )}
          </div>
        </div>
      )}

      <div className="today-metrics" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`today-tile-btn${tab === "pass" ? " active" : ""}`}
          onClick={() => setTab("pass")}
        >
          <div className="tv" style={{ color: "var(--green)" }}>{counts.exported}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已通过 / 待上架</div>
        </button>
        <button
          type="button"
          className={`today-tile-btn${tab === "block" ? " active" : ""}`}
          onClick={() => setTab("block")}
        >
          <div className="tv" style={{ color: "var(--red)" }}>{counts.blocked}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已拦截 / 已驳回</div>
        </button>
        <button
          type="button"
          className={`today-tile-btn${tab === "hold" ? " active" : ""}`}
          onClick={() => setTab("hold")}
        >
          <div className="tv" style={{ color: "var(--amber)" }}>{counts.held}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>待审批</div>
        </button>
      </div>

      <div className="glass" style={{ padding: 20, marginBottom: 16 }}>
        <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <div className="pill-row">
            <h2 style={{ margin: 0, fontSize: 18 }}>{tabTitle}</h2>
            <span style={{ fontSize: 12, color: "var(--faint)", fontWeight: 700 }}>
              点击任意商品行查看详情
            </span>
          </div>
          <div className="pill-row">
            <span className="badge b">当前显示 {list.length} 款</span>
            {tab === "hold" && held.length > 0 && onBatchApprove && (
              batchPassEnabled ? (
                <button
                  type="button"
                  className="btn primary"
                  style={{ padding: "6px 14px", fontSize: 12.5 }}
                  onClick={() => setBatchConfirmOpen(true)}
                >
                  批量通过（{held.length} 款）
                </button>
              ) : (
                <span className="badge n" style={{ fontSize: 11.5 }}>批量通过已在设置中关闭</span>
              )
            )}
          </div>
        </div>
        {tab === "hold" && holdStages.length > 1 && (
          <div className="pill-row" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`pick-chip${stageFilter === "全部" ? " active" : ""}`}
              onClick={() => setStageFilter("全部")}
            >
              全部 {heldAll.length}
            </button>
            {holdStages.map((st) => {
              const cnt = heldAll.filter((i) => i.stage_label === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  className={`pick-chip${stageFilter === st ? " active" : ""}`}
                  onClick={() => setStageFilter(st)}
                >
                  {st} {cnt}
                </button>
              );
            })}
          </div>
        )}
        {tab === "hold" ? (
          <div ref={listScrollRef} style={{ display: "grid", gap: 8 }}>
            {held.length === 0 ? (
              <span className="badge g">
                {heldAll.length === 0 ? "待审批队列已全部处理" : `当前筛选「${stageFilter}」暂无待审批款（其余 ${heldAll.length} 款未处理）`}
              </span>
            ) : (
              held.map((it) => {
                const isNew = hlSet.has(it.id);
                return (
                  <div
                    key={it.id}
                    ref={(el) => { rowRefs.current[it.id] = el; }}
                    role="button"
                    tabIndex={0}
                    className={`todo-row approval-row-click${isNew ? " new-hl" : ""}`}
                    aria-label={`查看 ${it.id} 商品详情`}
                    onClick={() => openDetail(it.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDetail(it.id);
                      }
                    }}
                  >
                    <img src={it.image_url || `/demo_images/${it.image_file}`} alt={it.id} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="pill-row" style={{ gap: 6 }}>
                        <b>{it.id} · {it.stage_label}</b>
                        {isNew && <span className="badge b" style={{ fontSize: 10.5, padding: "1px 7px" }}>新增待审</span>}
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--sub)", marginTop: 2 }}>{it.reason}</div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        onApprove(it.id, "通过");
                      }}
                    >
                      通过
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        onApprove(it.id, "驳回");
                      }}
                    >
                      驳回
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div ref={listScrollRef} style={{ maxHeight: 460, overflowY: "auto" }}>
            <table className="data-table">
              <thead><tr><th>编号</th><th>主题</th><th>环节</th><th>状态</th><th>原因</th></tr></thead>
              <tbody>
                {list.map((it) => {
                  const pubCnt = storePublishStats(it.id, publishEntries).published;
                  const passText = pubCnt > 0 ? `已上架 ${pubCnt}/6 店` : "已通过/待上架";
                  return (
                    <tr
                      key={it.id}
                      role="button"
                      tabIndex={0}
                      className="clickable-row"
                      aria-label={`查看 ${it.id} 商品详情`}
                      onClick={() => openDetail(it.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openDetail(it.id);
                        }
                      }}
                    >
                      <td style={{ fontWeight: 700, fontFamily: "var(--num)" }}>{it.id}</td>
                      <td>{it.theme}</td>
                      <td>{it.stage_label}</td>
                      <td>
                        <span className={`badge ${it.decision === "pass" ? "g" : "r"}`}>
                          {it.decision === "pass" ? passText : "已拦截/已驳回"}
                        </span>
                      </td>
                      <td>{it.reason || "通过检查，已生成商品包，待人工确认上架。"}</td>
                    </tr>
                  );
                })}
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

      {detailItem && (
        <ProductDetailDrawer
          item={detailItem}
          intakeTask={detailIntakeTask}
          approvalRecord={detailRecord}
          citations={citations}
          assignments={assignments}
          publishEntries={publishEntries}
          onClose={closeDetail}
          onApprove={detailItem.decision === "hold" ? handleApproveFromDrawer : undefined}
          queueInfo={
            detailQueueIdx >= 0
              ? { index: detailQueueIdx, total: held.length }
              : null
          }
        />
      )}

      {batchConfirmOpen && (
        <div className="scrim" onClick={() => setBatchConfirmOpen(false)}>
          <div className="modal" style={{ width: "min(480px, 100%)" }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="确认批量通过">
            <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 19 }}>确认批量通过</h2>
              <button type="button" className="btn ghost" onClick={() => setBatchConfirmOpen(false)}>✕</button>
            </div>
            <p style={{ margin: "6px 0 10px", lineHeight: 1.65, color: "var(--ink)" }}>
              即将批量通过当前筛选分类「<b>{currentCategoryLabel}</b>」下的 <b>{held.length} 款</b>待审批商品。高风险拦截款不会被包含。
            </p>
            <div className="alert-box muted" style={{ maxHeight: 120, overflowY: "auto" }}>
              <b>涉及款号：</b>{held.map((i) => i.id).join("、")}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button type="button" className="btn ghost" onClick={() => setBatchConfirmOpen(false)}>取消</button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  onBatchApprove?.(held.map((i) => i.id), "通过");
                  setBatchConfirmOpen(false);
                }}
              >
                确认通过 {held.length} 款
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CompliancePage({
  data,
  items,
  onInspectProduct,
}: {
  data: BootstrapData["compliance"];
  items: ProductItem[];
  onInspectProduct: (item: ProductItem) => void;
}) {
  const [filter, setFilter] = useState<"all" | "block" | "hold">("all");
  const [expandedLayer, setExpandedLayer] = useState<string | null>(null);
  const liveBlocked = items.filter((i) => i.decision === "block").length;
  const liveHeld = items.filter((i) => i.decision === "hold").length;
  const liveSeason = items.filter((i) => i.in_season_pool).length;
  const liveLayers = data.layers.map((r) => ({
    ...r,
    商品数: items.filter((it) => it.stage === r.检查层 && it.decision === r.处置).length,
  }));
  const visibleLayers = liveLayers.filter((r) => filter === "all" || r.处置 === filter);
  const maxCnt = Math.max(...visibleLayers.map((r) => r.商品数), 1);

  return (
    <div className="fade-in">
      <h1 className="page-title">合规中心</h1>
      <div className="today-metrics" style={{ marginBottom: 16 }}>
        <button
          className={`today-tile-btn${filter === "block" ? " active" : ""}`}
          onClick={() => { setFilter((p) => (p === "block" ? "all" : "block")); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--red)" }}>{liveBlocked}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>本轮已拦截</div>
        </button>
        <button
          className={`today-tile-btn${filter === "hold" ? " active" : ""}`}
          onClick={() => { setFilter((p) => (p === "hold" ? "all" : "hold")); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--amber)" }}>{liveHeld}</div>
          <div style={{ fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>
            {liveSeason > 0 ? `本轮待处理（含季节池 ${liveSeason}）` : "本轮待处理"}
          </div>
        </button>
        <button
          className={`today-tile-btn${filter === "all" ? " active" : ""}`}
          onClick={() => { setFilter("all"); setExpandedLayer(null); }}
        >
          <div className="tv" style={{ color: "var(--blue)" }}>{liveLayers.filter((r) => r.商品数 > 0).length}</div>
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
                    onInspectProduct={onInspectProduct}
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

export function SettingsPage({
  readonly,
  visionModel,
  textModel,
  shops,
  counts,
  settings,
  onUpdateSettings,
  onToggleShop,
  onGoShops,
  activeLlmConfig,
  onSaveLlmConfig,
  onResetLlmConfig,
  onClearLlmKey,
}: {
  readonly: boolean;
  visionModel: string;
  textModel: string;
  shops: ShopCard[];
  counts: { exported: number; blocked: number; held: number };
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleShop: (id: string) => void;
  onGoShops: () => void;
  activeLlmConfig?: LlmApiConfig | null;
  onSaveLlmConfig?: (cfg: LlmApiConfig) => void;
  onResetLlmConfig?: () => void;
  onClearLlmKey?: () => void;
}) {
  const [savedAt, setSavedAt] = useState<string>("即时生效");
  const [flash, setFlash] = useState(false);

  const {
    l1Pct,
    l2Thr,
    l3Thr,
    batchPass,
    ipBlacklist,
    whitelist,
    bannedWords,
    dailyGoal,
    notifyHold,
    notifyBlock,
    notifyDaily,
    remindTime,
  } = settings;

  const setL1Pct = (v: number) => onUpdateSettings({ l1Pct: v });
  const setL2Thr = (v: number) => onUpdateSettings({ l2Thr: v });
  const setL3Thr = (v: number) => onUpdateSettings({ l3Thr: v });
  const setBatchPass = (fn: (v: boolean) => boolean) => onUpdateSettings({ batchPass: fn(batchPass) });
  const setIpBlacklist = (v: string[]) => onUpdateSettings({ ipBlacklist: v });
  const setWhitelist = (v: string[]) => onUpdateSettings({ whitelist: v });
  const setBannedWords = (v: string[]) => onUpdateSettings({ bannedWords: v });
  const setDailyGoal = (v: number) => onUpdateSettings({ dailyGoal: v });
  const setNotifyHold = (fn: (v: boolean) => boolean) => onUpdateSettings({ notifyHold: fn(notifyHold) });
  const setNotifyBlock = (fn: (v: boolean) => boolean) => onUpdateSettings({ notifyBlock: fn(notifyBlock) });
  const setNotifyDaily = (fn: (v: boolean) => boolean) => onUpdateSettings({ notifyDaily: fn(notifyDaily) });
  const setRemindTime = (v: string) => onUpdateSettings({ remindTime: v });

  // 局部临时输入态
  const [ruleState, setRuleState] = useState("最新");
  const [syncTime, setSyncTime] = useState("09:42");
  const [newBlack, setNewBlack] = useState("");
  const [newWhite, setNewWhite] = useState("");
  const [newBanned, setNewBanned] = useState("");

  const markSaved = () => {
    setSavedAt(`已生效 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`);
    setFlash(false);
    requestAnimationFrame(() => setFlash(true));
  };

  const addTag = (val: string, list: string[], setList: (v: string[]) => void, clear: (v: string) => void) => {
    const t = val.trim();
    if (!t || list.includes(t)) return;
    setList([...list, t]);
    clear("");
    markSaved();
  };

  const removeTag = (val: string, list: string[], setList: (v: string[]) => void) => {
    setList(list.filter((x) => x !== val));
    markSaved();
  };

  const activeShopCount = shops.filter((s) => s.enabled).length;
  const perShopGoal = shops.length > 0 ? Math.round(dailyGoal / shops.length) : 0;

  return (
    <div className="fade-in">
      <div className="set-head-bar">
        <h1 className="page-title" style={{ margin: 0 }}>设置</h1>
        <span className={`set-saved${flash ? " flash" : ""}`}>{savedAt}</span>
      </div>

      <div className="set-grid-3">
        {/* 1. 店铺与平台 */}
        <section className="glass set-grid-card">
          <div className="set-card-head">
            <h2>店铺与平台</h2>
            <span className="badge g">上新中 {activeShopCount}/{shops.length}</span>
          </div>
          <div className="set-card-scroll">
            {shops.map((s) => (
              <div key={s.id} className="set-row compact">
                <span className="plat-tag">{s.platform}</span>
                <span className="smain">
                  <b>{s.name}</b>
                  <span className="ssub">{s.position} · 今日 <span className="num">{s.allocated}</span>/{s.daily_cap} 款</span>
                </span>
                <button
                  type="button"
                  className="switch"
                  aria-pressed={s.enabled}
                  aria-label={`${s.name}上新开关`}
                  onClick={() => { onToggleShop(s.id); markSaved(); }}
                />
              </div>
            ))}
          </div>
          <div className="set-foot compact">
            <span className="ssub">同步 {syncTime}</span>
            <button
              type="button"
              className="btn ghost"
              style={{ padding: "6px 12px", fontSize: 12 }}
              onClick={() => {
                setSyncTime(new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }));
                markSaved();
              }}
            >
              同步全部
            </button>
            <button type="button" className="btn primary" style={{ padding: "6px 12px", fontSize: 12 }} onClick={onGoShops}>
              ＋ 绑定
            </button>
          </div>
        </section>

        {/* 2. 审批规则 */}
        <section className="glass set-grid-card">
          <div className="set-card-head">
            <h2>审批规则</h2>
            <span className="badge a">待审批 {counts.held} 款</span>
          </div>
          <div className="set-card-scroll">
            <div className="set-slider compact">
              <div className="sline">
                <b>L1 抽检比例</b>
                <span className="set-val" style={{ fontSize: 16 }}>{l1Pct}<small>%</small></span>
              </div>
              <input
                className="set-range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={l1Pct}
                onChange={(e) => { setL1Pct(Number(e.target.value)); markSaved(); }}
                aria-label="L1 抽检比例"
              />
            </div>

            <div className="set-slider compact">
              <div className="sline">
                <b>L2 审批阈值</b>
                <span className="set-val" style={{ fontSize: 16 }}>≥{l2Thr}<small>%</small></span>
              </div>
              <input
                className="set-range"
                type="range"
                min={50}
                max={95}
                step={1}
                value={l2Thr}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setL2Thr(v);
                  if (v >= l3Thr) setL3Thr(Math.min(99, v + 1));
                  markSaved();
                }}
                aria-label="L2 审批阈值"
              />
            </div>

            <div className="set-slider compact">
              <div className="sline">
                <b>L3 拦截阈值</b>
                <span className="set-val" style={{ fontSize: 16 }}>≥{l3Thr}<small>%</small></span>
              </div>
              <input
                className="set-range"
                type="range"
                min={70}
                max={99}
                step={1}
                value={l3Thr}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setL3Thr(v);
                  if (v <= l2Thr) setL2Thr(Math.max(50, v - 1));
                  markSaved();
                }}
                aria-label="L3 拦截阈值"
              />
            </div>

            <div className="set-row compact">
              <span className="smain">
                <b>批量通过</b>
                <span className="ssub">自动跳过 L3 高风险</span>
              </span>
              <button
                type="button"
                className="switch"
                aria-pressed={batchPass}
                aria-label="批量通过开关"
                onClick={() => { setBatchPass((v) => !v); markSaved(); }}
              />
            </div>
          </div>
          <div className="set-foot compact">
            <span className="smain" style={{ flex: 1 }}>
              <b style={{ fontSize: 13 }}>高风险强制人工</b>
              <span className="ssub">不可关闭</span>
            </span>
            <span className="badge r">已锁定</span>
          </div>
        </section>

        {/* 3. 合规规则 */}
        <section className="glass set-grid-card">
          <div className="set-card-head">
            <h2>合规规则</h2>
            <span className="badge b">版本 v2.4</span>
          </div>
          <div className="set-card-scroll">
            <div className="tag-group compact">
              <div className="tag-head">
                <b>IP 黑名单</b>
                <span className="tn">{ipBlacklist.length}</span>
              </div>
              <div className="tag-list">
                {ipBlacklist.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="rule-tag r compact"
                    onClick={() => removeTag(tag, ipBlacklist, setIpBlacklist)}
                    aria-label={`移除黑名单 ${tag}`}
                  >
                    {tag}<span className="x">✕</span>
                  </button>
                ))}
              </div>
              <form className="tag-add" onSubmit={(e) => { e.preventDefault(); addTag(newBlack, ipBlacklist, setIpBlacklist, setNewBlack); }}>
                <input type="text" value={newBlack} onChange={(e) => setNewBlack(e.target.value)} placeholder="新增 IP 黑名单" aria-label="新增 IP 黑名单" />
                <button type="submit">添加</button>
              </form>
            </div>

            <div className="tag-group compact">
              <div className="tag-head">
                <b>通用元素白名单</b>
                <span className="tn">{whitelist.length}</span>
              </div>
              <div className="tag-list">
                {whitelist.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="rule-tag g compact"
                    onClick={() => removeTag(tag, whitelist, setWhitelist)}
                    aria-label={`移除白名单 ${tag}`}
                  >
                    {tag}<span className="x">✕</span>
                  </button>
                ))}
              </div>
              <form className="tag-add" onSubmit={(e) => { e.preventDefault(); addTag(newWhite, whitelist, setWhitelist, setNewWhite); }}>
                <input type="text" value={newWhite} onChange={(e) => setNewWhite(e.target.value)} placeholder="新增白名单" aria-label="新增通用元素白名单" />
                <button type="submit">添加</button>
              </form>
            </div>

            <div className="tag-group compact">
              <div className="tag-head">
                <b>违禁词库</b>
                <span className="tn">{bannedWords.length}</span>
              </div>
              <div className="tag-list">
                {bannedWords.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="rule-tag a compact"
                    onClick={() => removeTag(tag, bannedWords, setBannedWords)}
                    aria-label={`移除违禁词 ${tag}`}
                  >
                    {tag}<span className="x">✕</span>
                  </button>
                ))}
              </div>
              <form className="tag-add" onSubmit={(e) => { e.preventDefault(); addTag(newBanned, bannedWords, setBannedWords, setNewBanned); }}>
                <input type="text" value={newBanned} onChange={(e) => setNewBanned(e.target.value)} placeholder="新增违禁词" aria-label="新增违禁词" />
                <button type="submit">添加</button>
              </form>
            </div>
          </div>
          <div className="set-foot compact">
            <span className="ssub">规则更新：{ruleState}</span>
            <button
              type="button"
              className="pick-chip"
              style={{ marginLeft: "auto" }}
              onClick={() => { setRuleState("已校验最新"); markSaved(); }}
            >
              检查更新
            </button>
          </div>
        </section>

        {/* 4. 大模型 API 配置（等高摘要卡，点击弹出居中弹窗） */}
        <LlmApiConfigCard
          defaultVisionModel={visionModel}
          defaultTextModel={textModel}
          activeConfig={activeLlmConfig ?? null}
          onSaveActive={(cfg) => onSaveLlmConfig?.(cfg)}
          onResetDefault={() => onResetLlmConfig?.()}
          onClearKey={() => onClearLlmKey?.()}
          onNotify={markSaved}
        />

        {/* 5. 模型状态（由原「模型与通知」拆出） */}
        <section className="glass set-grid-card">
          <div className="set-card-head">
            <h2>模型状态</h2>
            <span className="badge g">{activeLlmConfig ? "自定义已启用" : readonly ? "接口正常" : "本地直连"}</span>
          </div>
          <div className="set-card-scroll">
            <div className="set-row compact">
              <span className="model-dot" aria-hidden="true" />
              <span className="smain">
                <b>视觉合规模型</b>
                <span className="ssub">{activeLlmConfig?.visionModel || visionModel} · 平均 <span className="num">1.2s</span></span>
              </span>
              <span className="badge g">正常</span>
            </div>
            <div className="set-row compact">
              <span className="model-dot" aria-hidden="true" />
              <span className="smain">
                <b>文案生成模型</b>
                <span className="ssub">{activeLlmConfig?.textModel || textModel} · 平均 <span className="num">0.8s</span></span>
              </span>
              <span className="badge g">正常</span>
            </div>
            <div className="set-row compact">
              <span className="model-dot" aria-hidden="true" />
              <span className="smain">
                <b>选品趋势模型</b>
                <span className="ssub">平均响应 <span className="num">1.4s</span></span>
              </span>
              <span className="badge g">正常</span>
            </div>
            <div className="set-slider compact">
              <div className="sline">
                <b>每日上新目标</b>
                <span className="set-val" style={{ fontSize: 16 }}>{dailyGoal}<small> 款/天</small></span>
              </div>
              <input
                className="set-range"
                type="range"
                min={20}
                max={240}
                step={10}
                value={dailyGoal}
                onChange={(e) => { setDailyGoal(Number(e.target.value)); markSaved(); }}
                aria-label="每日上新目标"
              />
            </div>
          </div>
          <div className="set-foot compact">
            <span className="ssub">每店目标 <b className="num" style={{ color: "var(--blue)" }}>{perShopGoal}</b> 款/天 · {shops.length} 店</span>
            <strong style={{ marginLeft: "auto", fontFamily: "var(--num)", fontSize: 14 }}>{dailyGoal} 款/天</strong>
          </div>
        </section>

        {/* 6. 通知设置（由原「模型与通知」拆出） */}
        <section className="glass set-grid-card">
          <div className="set-card-head">
            <h2>通知设置</h2>
            <span className="badge b">提醒 {remindTime}</span>
          </div>
          <div className="set-card-scroll">
            <div className="set-row compact">
              <span className="smain">
                <b>待审批提醒</b>
                <span className="ssub">待审批 <span className="num">{counts.held}</span> 款</span>
              </span>
              <button
                type="button"
                className="switch"
                aria-pressed={notifyHold}
                aria-label="待审批提醒开关"
                onClick={() => { setNotifyHold((v) => !v); markSaved(); }}
              />
            </div>
            <div className="set-row compact">
              <span className="smain">
                <b>拦截汇总提醒</b>
                <span className="ssub">已拦截 <span className="num">{counts.blocked}</span> 款</span>
              </span>
              <button
                type="button"
                className="switch"
                aria-pressed={notifyBlock}
                aria-label="拦截汇总提醒开关"
                onClick={() => { setNotifyBlock((v) => !v); markSaved(); }}
              />
            </div>
            <div className="set-row compact">
              <span className="smain">
                <b>每日成果推送</b>
                <span className="ssub">待上架 <span className="num">{counts.exported}</span> 款</span>
              </span>
              <button
                type="button"
                className="switch"
                aria-pressed={notifyDaily}
                aria-label="每日成果推送开关"
                onClick={() => { setNotifyDaily((v) => !v); markSaved(); }}
              />
            </div>
          </div>
          <div className="set-foot compact">
            <span className="smain" style={{ flex: 1 }}><b style={{ fontSize: 13 }}>提醒时间</b></span>
            <select
              className="set-select"
              value={remindTime}
              onChange={(e) => { setRemindTime(e.target.value); markSaved(); }}
              aria-label="提醒时间"
            >
              {["08:00", "09:00", "12:00", "18:00", "21:00"].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </section>
      </div>
    </div>
  );
}
