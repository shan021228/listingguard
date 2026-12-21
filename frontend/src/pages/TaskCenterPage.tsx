import { useMemo, useState } from "react";
import { ALL_STORES } from "../data/intake";
import type { IntakeTask, ProductItem } from "../types";

type ColKey = "选品" | "合规预检" | "类目属性" | "定价" | "人工审批" | "已导出" | "已拦截";

const COLUMNS: Array<{ key: ColKey; color: string }> = [
  { key: "选品", color: "#7867e8" },
  { key: "合规预检", color: "#3b82f6" },
  { key: "类目属性", color: "#6366f1" },
  { key: "定价", color: "#8b5cf6" },
  { key: "人工审批", color: "#e8a33d" },
  { key: "已导出", color: "#129a52" },
  { key: "已拦截", color: "#e03a2f" },
];

interface KanbanCard {
  id: string;
  col: ColKey;
  theme: string;
  store: string;
  image_file: string;
  statusText: string;
  statusCls: "g" | "r" | "a" | "b";
  dwell: string;
  stuck: boolean;
  reason: string;
  isHold: boolean;
  isIntake?: boolean;
  intakeId?: string;
  stageLabel: string;
}

interface Props {
  items: ProductItem[];
  intakeTasks: IntakeTask[];
  counts: { exported: number; blocked: number; held: number };
  onGoApproval: () => void;
  onAdvanceIntake: (id: string) => void;
}

function dwellFor(item: ProductItem, idx: number): string {
  if (item.decision === "hold") {
    return item.stage === "season_window" ? "5h 12m" : item.stage === "material_missing" ? "3h 40m" : "1h 18m";
  }
  if (item.decision === "block") return `${12 + (idx % 9) * 3}m`;
  return `${20 + (idx % 7) * 5}m`;
}

export function TaskCenterPage({ items, intakeTasks, counts, onGoApproval, onAdvanceIntake }: Props) {
  const [storeFilter, setStoreFilter] = useState<string>("全部店铺");
  const [stageFilter, setStageFilter] = useState<string>("全部阶段");
  const [selected, setSelected] = useState<KanbanCard | null>(null);

  const cards = useMemo<KanbanCard[]>(() => {
    const out: KanbanCard[] = [];

    // 1. 会话内新建任务（进入选品 / 合规预检 / 类目属性 / 定价 / 人工审批 / 已导出）
    intakeTasks.forEach((t) => {
      const col: ColKey = t.stage;
      out.push({
        id: t.id,
        col,
        theme: t.theme || "日常",
        store: t.stores.length === 6 ? "全部6店" : t.stores.join("、"),
        image_file: "DEMO_NY_黑金跨年.jpg",
        statusText: t.stage === "已导出" ? "已导出" : "进行中",
        statusCls: t.stage === "已导出" ? "g" : "b",
        dwell: "刚刚",
        stuck: t.risk === "medium",
        reason: t.note,
        isHold: t.stage === "人工审批",
        isIntake: true,
        intakeId: t.id,
        stageLabel: t.stage,
      });
    });

    // 2. 50 款主数据映射到七列（已导出 18 / 已拦截 24 / 待人工 8）
    items.forEach((it, idx) => {
      const store = ALL_STORES[idx % ALL_STORES.length];
      let col: ColKey = "已导出";
      let statusText = "已导出";
      let statusCls: "g" | "r" | "a" | "b" = "g";
      let stuck = false;

      if (it.decision === "block") {
        col = "已拦截";
        statusText = "已拦截";
        statusCls = "r";
      } else if (it.decision === "hold") {
        col = "人工审批";
        statusText = "待人工";
        statusCls = "a";
        stuck = it.stage === "material_missing" || it.stage === "size_unit" || it.stage === "season_window";
      }

      out.push({
        id: it.id,
        col,
        theme: it.theme || "—",
        store,
        image_file: it.image_file,
        statusText,
        statusCls,
        dwell: dwellFor(it, idx),
        stuck,
        reason: it.reason || "已通过全部合规检查并完成导出。",
        isHold: it.decision === "hold",
        stageLabel: it.stage_label,
      });
    });

    return out;
  }, [items, intakeTasks]);

  const filtered = useMemo(() => {
    return cards.filter((c) => {
      if (storeFilter !== "全部店铺" && !c.store.includes(storeFilter) && c.store !== "全部6店") return false;
      if (stageFilter !== "全部阶段" && c.col !== stageFilter) return false;
      return true;
    });
  }, [cards, storeFilter, stageFilter]);

  const stuckCount = cards.filter((c) => c.stuck).length;
  const inProgressCount = cards.filter((c) => c.col !== "已导出" && c.col !== "已拦截").length;

  return (
    <div className="fade-in">
      <h1 className="page-title">任务中心</h1>

      {/* 顶部汇总：进行中 / 已导出 18 / 已拦截 24 / 卡住 */}
      <div className="tc-metrics">
        <div className="today-tile">
          <div className="tv" style={{ color: "var(--blue)" }}>{inProgressCount}</div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>进行中</div>
        </div>
        <div className="today-tile">
          <div className="tv" style={{ color: "var(--green)" }}>{counts.exported}</div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已导出</div>
        </div>
        <div className="today-tile">
          <div className="tv" style={{ color: "var(--red)" }}>{counts.blocked}</div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>已拦截</div>
        </div>
        <div className="today-tile">
          <div className="tv" style={{ color: "var(--amber)" }}>{stuckCount}</div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--sub)", marginTop: 4 }}>卡住</div>
        </div>
      </div>

      {/* 按店铺 / 阶段筛选 */}
      <div className="glass tc-filters">
        <div className="pill-row">
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--sub)", width: 38 }}>店铺</span>
          {["全部店铺", ...ALL_STORES].map((s) => (
            <button key={s} className={`pick-chip${storeFilter === s ? " active" : ""}`} onClick={() => setStoreFilter(s)}>
              {s}
            </button>
          ))}
        </div>
        <div className="pill-row" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--sub)", width: 38 }}>阶段</span>
          {["全部阶段", ...COLUMNS.map((c) => c.key)].map((st) => (
            <button key={st} className={`pick-chip${stageFilter === st ? " active" : ""}`} onClick={() => setStageFilter(st)}>
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* 七列阶段看板 */}
      <div className="tc-board">
        {COLUMNS.map((col) => {
          const colCards = filtered.filter((c) => c.col === col.key);
          return (
            <div key={col.key} className="tc-col">
              <div className="tc-col-head">
                <i style={{ background: col.color }} />
                <b>{col.key}</b>
                <span>{colCards.length}</span>
              </div>
              <div className="tc-col-body">
                {colCards.length === 0 ? (
                  <div className="tc-empty">暂无任务</div>
                ) : (
                  colCards.map((card) => (
                    <button
                      key={card.id}
                      className={`tc-card${card.stuck ? " stuck" : ""}`}
                      onClick={() => setSelected(card)}
                    >
                      <img src={`/demo_images/${card.image_file}`} alt={card.id} />
                      <div className="tc-card-row">
                        <span className="tc-code">{card.id}</span>
                        <span className={`badge ${card.statusCls}`} style={{ fontSize: 10.5, padding: "2px 7px" }}>
                          {card.statusText}
                        </span>
                      </div>
                      <div className="tc-meta">
                        {card.theme} · {card.store}
                      </div>
                      <div className="tc-dwell">停留 {card.dwell}</div>
                      {card.stuck && <div className="tc-stuck-why">⚠ {card.reason}</div>}
                    </button>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 点卡看处置记录（待人工只跳审批中心，不做决策） */}
      {selected && (
        <div className="scrim" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{selected.id} · 处置记录</h2>
              <button className="btn ghost" onClick={() => setSelected(null)}>✕</button>
            </div>
            <img
              src={`/demo_images/${selected.image_file}`}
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
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
              {selected.isIntake && selected.intakeId && selected.col !== "已导出" && (
                <button
                  className="btn primary"
                  onClick={() => {
                    onAdvanceIntake(selected.intakeId!);
                    setSelected(null);
                  }}
                >
                  推进下一阶段 →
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
