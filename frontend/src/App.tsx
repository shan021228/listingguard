import { useEffect, useMemo, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { PublishModal, type PublishReceipt } from "./components/PublishModal";
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { ShopsPage } from "./pages/ShopsPage";
import { TaskCenterPage } from "./pages/TaskCenterPage";
import {
  ApprovalPage,
  CompliancePage,
  LibraryPage,
  SettingsPage,
} from "./pages/OtherModules";
import type { BootstrapData, DemoApprovalRecord, IntakeTask, ModuleId, ProductItem, ShopCard } from "./types";

const STAGE_ORDER: IntakeTask["stage"][] = ["合规预检", "类目属性", "定价", "人工审批", "已导出"];

export function App() {
  const [data, setData] = useState<BootstrapData | null>(null);
  const [active, setActive] = useState<ModuleId>("workbench");
  const [libFilter, setLibFilter] = useState<"all" | "pass" | "block" | "hold">("all");
  const [approvals, setApprovals] = useState<Record<string, DemoApprovalRecord>>({});
  const [intakeTasks, setIntakeTasks] = useState<IntakeTask[]>([]);
  const [highlightedTaskIds, setHighlightedTaskIds] = useState<string[]>([]);
  const [shops, setShops] = useState<ShopCard[]>([]);
  const [focusedShop, setFocusedShop] = useState<string | null>(null);
  const [publishedMap, setPublishedMap] = useState<Record<string, PublishReceipt>>({});
  const [publishQueue, setPublishQueue] = useState<{ items: ProductItem[]; skipped: number; defaultStore?: string } | null>(null);

  useEffect(() => {
    fetch("/snapshot.json")
      .then((r) => r.json())
      .then((d: BootstrapData) => {
        setData(d);
        setShops(d.shops.cards);
        setFocusedShop(d.shops.cards[0]?.id ?? null);
      });
  }, []);

  const items = useMemo(() => {
    if (!data) return [];
    return data.products.map((p) => {
      const rec = approvals[p.id];
      if (rec && p.decision === "hold") {
        return {
          ...p,
          decision: rec.result === "通过" ? ("pass" as const) : ("block" as const),
          stage_label: rec.result === "通过" ? "已导出" : p.stage_label,
        };
      }
      return p;
    });
  }, [data, approvals]);

  const counts = useMemo(
    () => ({
      exported: items.filter((i) => i.decision === "pass").length,
      blocked: items.filter((i) => i.decision === "block").length,
      held: items.filter((i) => i.decision === "hold").length,
    }),
    [items]
  );

  // 实时联动：会话内「已导出」的上新任务自动计入对应店铺的上架数量、进度环与时间线
  const liveShops = useMemo(() => {
    const exportedTasks = intakeTasks.filter((t) => t.stage === "已导出");
    if (exportedTasks.length === 0) return shops;
    return shops.map((s) => {
      const hits = exportedTasks.filter((t) => t.stores.includes(s.id));
      if (hits.length === 0) return s;
      const newAllocated = s.allocated + hits.length;
      const newEvents = hits.map((t) => ({
        time: t.created_at,
        tone: "green" as const,
        title: `新上架：${t.title}`,
        detail: `${t.source}${t.user_edited ? " · 已手动调整" : " · 自动审批通过"}`,
      }));
      return {
        ...s,
        allocated: newAllocated,
        progress_pct: s.daily_cap > 0 ? Math.min(100, Math.round((100 * newAllocated) / s.daily_cap)) : s.progress_pct,
        events: [...newEvents, ...s.events],
      };
    });
  }, [shops, intakeTasks]);

  const onApprove = (id: string, result: "通过" | "驳回") => {
    const orig = data?.products.find((p) => p.id === id);
    if (!orig || orig.decision !== "hold") return; // 合规红线：高风险拦截款不可放行
    setApprovals((prev) => ({
      ...prev,
      [id]: { product_id: id, result, approver: "运营审批人", reason: "", decided_at: new Date().toLocaleTimeString("zh-CN", { hour12: false }) },
    }));
  };

  const onOpenPublish = (list: ProductItem[], defaultStore?: string) => {
    const eligible = list.filter((it) => it.decision === "pass" && !publishedMap[it.id]);
    const skipped = list.length - eligible.length;
    setPublishQueue({ items: eligible, skipped, defaultStore });
  };

  if (!data) {
    return <div style={{ padding: 48, fontWeight: 700, color: "var(--sub)" }}>加载中…</div>;
  }

  const approvalRecords = Object.values(approvals).reverse();

  return (
    <div className="app-shell">
      <div className="orb o1" />
      <div className="orb o2" />
      <div className="orb o3" />
      <Sidebar
        active={active}
        onSelect={setActive}
        productCount={items.length}
        heldCount={counts.held}
        blockedCount={counts.blocked}
        shopCount={liveShops.length}
      />
      <main className={`main${active === "tasks" ? " wide" : ""}`}>
        {active === "workbench" && (
          <WorkbenchPage
            items={items}
            shops={liveShops}
            counts={counts}
            hasDecisions={approvalRecords.length > 0}
            onApprove={onApprove}
            onResetApprovals={() => setApprovals({})}
            onCreateTasks={(ts) => {
              setIntakeTasks((prev) => [...ts, ...prev]);
              setHighlightedTaskIds(ts.map((t) => t.id));
              setActive("tasks");
              // 自动推进完整流水线：合规预检 → 类目属性 → 定价 → 人工审批 → 已导出（自动审批）
              const ids = new Set(ts.map((t) => t.id));
              const stages: Array<{ stage: IntakeTask["stage"]; delay: number; note?: string; auto?: boolean }> = [
                { stage: "类目属性", delay: 320 },
                { stage: "定价", delay: 640 },
                { stage: "人工审批", delay: 960 },
                { stage: "已导出", delay: 1320, note: "自动审批通过 · 已生成最终商品包，不满意可随时修改", auto: true },
              ];
              stages.forEach(({ stage, delay, note, auto }) => {
                window.setTimeout(() => {
                  setIntakeTasks((prev) =>
                    prev.map((t) =>
                      ids.has(t.id) && !t.user_edited
                        ? {
                            ...t,
                            stage,
                            note: note ?? t.note,
                            auto_approved: auto ? true : t.auto_approved,
                          }
                        : t
                    )
                  );
                }, delay);
              });
            }}
            onOpenShop={(sid) => {
              setFocusedShop(sid);
              setActive("shops");
            }}
            onJumpFilter={(f) => {
              setLibFilter(f);
              setActive("library");
            }}
            onNavigate={setActive}
          />
        )}
        {active === "shops" && (
          <ShopsPage
            shops={liveShops}
            items={items}
            intakeTasks={intakeTasks}
            focusedId={focusedShop}
            onFocus={setFocusedShop}
            onToggle={(id) =>
              setShops((prev) =>
                prev.map((s) =>
                  s.id === id
                    ? {
                        ...s,
                        enabled: !s.enabled,
                        status_label: !s.enabled ? (s.is_demo_bound ? "已绑定" : "已连接") : "已停用",
                        events: [
                          { time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), tone: !s.enabled ? "green" : "yellow", title: !s.enabled ? "状态切换：已启用" : "状态切换：已停用", detail: "会话内操作" },
                          ...s.events,
                        ],
                      }
                    : s
                )
              )
            }
            onBatchEnable={(ids, enabled) =>
              setShops((prev) =>
                prev.map((s) =>
                  ids.includes(s.id)
                    ? { ...s, enabled, status_label: enabled ? (s.is_demo_bound ? "已绑定" : "已连接") : "已停用" }
                    : s
                )
              )
            }
            onBatchPosition={(ids, pos) =>
              setShops((prev) => prev.map((s) => (ids.includes(s.id) ? { ...s, position: pos } : s)))
            }
            onUpdatePosition={(id, pos) =>
              setShops((prev) => prev.map((s) => (s.id === id ? { ...s, position: pos } : s)))
            }
            onBindShop={(draft) => {
              const sid = `店${shops.length + 1}`;
              setShops((prev) => [
                ...prev,
                {
                  id: sid,
                  name: draft.name || `${sid}（${draft.platform}）`,
                  platform: draft.platform,
                  position: draft.position || "综合主题店",
                  enabled: true,
                  connection_status: "已连接",
                  is_demo_bound: true,
                  daily_cap: draft.daily_cap,
                  allocated: 0,
                  progress_pct: 0,
                  blocked_est: 0,
                  held_est: 0,
                  spark_exposure: [30, 38, 42, 48, 52, 60],
                  spark_conv: [24, 30, 34, 36, 40, 46],
                  spark_compliance: [90, 92, 94, 96, 98, 100],
                  status_label: "已绑定",
                  events: [{ time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), tone: "purple", title: `完成 ${draft.platform} 店铺绑定`, detail: "四步向导已确认" }],
                },
              ]);
              setFocusedShop(sid);
            }}
            assignments={data.shops.assignments}
          />
        )}
        {active === "library" && (
          <LibraryPage
            items={items}
            initialFilter={libFilter}
            publishedMap={publishedMap}
            onRequestPublish={onOpenPublish}
          />
        )}
        {active === "tasks" && (
          <TaskCenterPage
            items={items}
            intakeTasks={intakeTasks}
            counts={counts}
            publishedMap={publishedMap}
            highlightedIds={highlightedTaskIds}
            onClearHighlight={() => setHighlightedTaskIds([])}
            onGoApproval={() => setActive("approval")}
            onRequestPublish={onOpenPublish}
            onAdvanceIntake={(id) =>
              setIntakeTasks((prev) =>
                prev.map((t) => {
                  const idx = STAGE_ORDER.indexOf(t.stage);
                  return t.id === id && idx >= 0 && idx < STAGE_ORDER.length - 1 ? { ...t, stage: STAGE_ORDER[idx + 1] } : t;
                })
              )
            }
            onUpdateIntake={(id, patch) =>
              setIntakeTasks((prev) =>
                prev.map((t) => (t.id === id ? { ...t, ...patch, user_edited: true } : t))
              )
            }
            onOpenShop={(sid) => {
              setFocusedShop(sid);
              setActive("shops");
            }}
          />
        )}
        {active === "approval" && (
          <ApprovalPage items={items} counts={counts} records={approvalRecords} onApprove={onApprove} onReset={() => setApprovals({})} />
        )}
        {active === "compliance" && <CompliancePage data={data.compliance} items={items} />}
        {active === "settings" && (
          <SettingsPage
            readonly={data.readonly}
            visionModel={data.vision_model}
            textModel={data.text_model}
            shops={liveShops}
            counts={counts}
            onToggleShop={(id) =>
              setShops((prev) =>
                prev.map((s) =>
                  s.id === id
                    ? {
                        ...s,
                        enabled: !s.enabled,
                        status_label: !s.enabled ? (s.is_demo_bound ? "已绑定" : "已连接") : "已停用",
                        events: [
                          { time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), tone: !s.enabled ? "green" : "yellow", title: !s.enabled ? "状态切换：已启用" : "状态切换：已停用", detail: "设置页同步" },
                          ...s.events,
                        ],
                      }
                    : s
                )
              )
            }
            onGoShops={() => setActive("shops")}
          />
        )}
      </main>
      {publishQueue && (
        <PublishModal
          candidates={publishQueue.items}
          skippedCount={publishQueue.skipped}
          defaultStore={publishQueue.defaultStore}
          onConfirm={(receipts) => {
            setPublishedMap((prev) => {
              const next = { ...prev };
              receipts.forEach((r) => {
                next[r.productId] = r;
              });
              return next;
            });
          }}
          onCancel={() => setPublishQueue(null)}
        />
      )}
    </div>
  );
}
