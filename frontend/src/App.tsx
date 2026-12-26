import { useEffect, useMemo, useRef, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { PublishModal, type StorePublishEntry } from "./components/PublishModal";
import {
  IntakePipelineModal,
  buildInitialPipelineBatch,
  runRealIntakeBatch,
} from "./components/IntakePipelineModal";
import { ProductDetailDrawer } from "./components/ProductDetailDrawer";
import { loadRememberedLlmConfig, LLM_PRESETS } from "./components/LlmApiConfigCard";
import { evaluateSeasonWindow } from "./utils/season";
import type { SheinPlatformMapping, SheinScenario, SheinStoreProfile } from "./shein/types";
import { INITIAL_STORE_PROFILES, getInitialStoreProfile } from "./shein/mockProvider";
import {
  applyWebhookEvent,
  mappingKey,
  resolveConfirmingMapping,
  runSheinPublishSequence,
} from "./shein/publishEngine";
import { ALL_STORES } from "./data/intake";
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { ShopsPage } from "./pages/ShopsPage";
import { TaskCenterPage } from "./pages/TaskCenterPage";
import {
  ApprovalPage,
  CompliancePage,
  LibraryPage,
  SettingsPage,
} from "./pages/OtherModules";
import type {
  AppSettings,
  BootstrapData,
  DemoApprovalRecord,
  IntakeTask,
  LlmApiConfig,
  ModuleId,
  PipelineBatchState,
  ProductItem,
  ShopCard,
} from "./types";

const STAGE_ORDER: IntakeTask["stage"][] = ["合规预检", "类目属性", "定价", "人工审批", "待上架"];

const DEFAULT_APP_SETTINGS: AppSettings = {
  l1Pct: 20,
  l2Thr: 75,
  l3Thr: 90,
  batchPass: true,
  ipBlacklist: ["知名动漫形象", "影视角色", "体育队徽", "品牌标志", "游戏角色"],
  whitelist: ["南瓜", "雪花", "圣诞树", "气球", "花园", "彩虹"],
  bannedWords: ["官方同款", "原单", "联名款", "限量复刻"],
  dailyGoal: 120,
  notifyHold: true,
  notifyBlock: true,
  notifyDaily: false,
  remindTime: "09:00",
};

export function App() {
  const [data, setData] = useState<BootstrapData | null>(null);
  const [active, setActive] = useState<ModuleId>("workbench");
  const [libFilter, setLibFilter] = useState<"all" | "pass" | "block" | "hold" | "season">("all");
  const [approvals, setApprovals] = useState<Record<string, DemoApprovalRecord>>({});
  const [offSeasonPromoted, setOffSeasonPromoted] = useState<Record<string, boolean>>({});
  const [intakeTasks, setIntakeTasks] = useState<IntakeTask[]>([]);
  const [highlightedTaskIds, setHighlightedTaskIds] = useState<string[]>([]);
  const [shops, setShops] = useState<ShopCard[]>([]);
  const [focusedShop, setFocusedShop] = useState<string | null>(null);
  const [publishEntries, setPublishEntries] = useState<Record<string, StorePublishEntry>>({});
  const [publishQueue, setPublishQueue] = useState<{ items: ProductItem[]; skipped: number } | null>(null);
  const [pipelineBatch, setPipelineBatch] = useState<PipelineBatchState | null>(null);
  const [pipelineMinimized, setPipelineMinimized] = useState(false);
  const pipelineCancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const [activeLlmConfig, setActiveLlmConfig] = useState<LlmApiConfig | null>(() => loadRememberedLlmConfig());
  const [appSettings, setAppSettings] = useState<AppSettings>(() => ({ ...DEFAULT_APP_SETTINGS }));
  const [sheinProfiles, setSheinProfiles] = useState<Record<string, SheinStoreProfile>>(() => ({ ...INITIAL_STORE_PROFILES }));
  const [sheinMappings, setSheinMappings] = useState<Record<string, SheinPlatformMapping>>({});
  const processedWebhookIdsRef = useRef<Set<string>>(new Set());
  const [sheinToast, setSheinToast] = useState<string | null>(null);

  const handleReauthShop = (shopId: string) => {
    const now = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
    const fullNow = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    setSheinProfiles((prev) => {
      const cur = prev[shopId] ?? getInitialStoreProfile(shopId);
      const nextQuota = Math.max(20, cur.dailyQuota || 20);
      return {
        ...prev,
        [shopId]: {
          ...cur,
          authStatus: "authorized",
          dailyQuota: nextQuota,
          remainingQuota: nextQuota,
          categorySyncedAt: `今天 ${now}`,
        },
      };
    });
    setShops((prev) =>
      prev.map((s) =>
        s.id === shopId
          ? {
              ...s,
              enabled: true,
              connection_status: "已连接",
              status_label: "已连接",
              events: [
                {
                  time: fullNow,
                  tone: "green",
                  title: "平台重新授权成功（演示校验）",
                  detail: `授权状态已恢复为已授权，今日上架额度已刷新`,
                },
                ...s.events,
              ],
            }
          : s
      )
    );
    setSheinToast(`${shopId} 授权已恢复，现可在上架弹窗中勾选发布`);
  };

  useEffect(() => {
    if (!sheinToast) return;
    const t = window.setTimeout(() => setSheinToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [sheinToast]);

  const handleSheinPublish = (item: ProductItem, storeId: string, scenario: SheinScenario) => {
    const key = mappingKey(item.id, storeId);
    const profile = sheinProfiles[storeId] ?? getInitialStoreProfile(storeId);
    const existing = sheinMappings[key] ?? null;
    void runSheinPublishSequence({
      item,
      profile,
      existing,
      scenario,
      onUpdate: (next) => {
        setSheinMappings((prev) => ({ ...prev, [key]: next }));
        if (next.publishStatus === "published") {
          setPublishEntries((prev) => ({
            ...prev,
            [key]: {
              productId: item.id,
              store: storeId,
              title: item.package?.title || item.style || item.id,
              priceYuan: item.cost_cents ? Number(((item.cost_cents / 100) * 2.2).toFixed(2)) : 26.4,
              status: "published",
              receiptId: next.spuId || next.requestId,
              publishedAt: next.auditUpdatedAt || new Date().toLocaleTimeString("zh-CN", { hour12: false }),
            },
          }));
        }
      },
    }).then((finalMap) => {
      if (finalMap.publishStatus === "published") {
        setSheinToast(`演示模拟：${item.id} → ${storeId} 平台审核通过（${finalMap.spuId}）`);
      } else if (finalMap.publishStatus === "rejected") {
        setSheinToast(`演示模拟：${item.id} 被驳回，已进入待修复（${finalMap.rejectField}）`);
      } else if (finalMap.publishStatus === "confirming") {
        setSheinToast(`演示模拟：请求超时，已进入结果确认中，请点击「查询平台状态」`);
      } else if (finalMap.validationIssues.length > 0) {
        setSheinToast(`发布前校验未通过（${finalMap.validationIssues.length} 项），未生成平台商品`);
      }
    });
  };

  const handleSheinResolveConfirm = (itemId: string, storeId: string) => {
    const key = mappingKey(itemId, storeId);
    const existing = sheinMappings[key];
    if (!existing) return;
    void resolveConfirmingMapping(existing).then((next) => {
      setSheinMappings((prev) => ({ ...prev, [key]: next }));
      if (next.publishStatus === "published") {
        const it = items.find((p) => p.id === itemId);
        setPublishEntries((prev) => ({
          ...prev,
          [key]: {
            productId: itemId,
            store: storeId,
            title: it?.package?.title || it?.style || itemId,
            priceYuan: it?.cost_cents ? Number(((it.cost_cents / 100) * 2.2).toFixed(2)) : 26.4,
            status: "published",
            receiptId: next.spuId || next.requestId,
            publishedAt: next.auditUpdatedAt || new Date().toLocaleTimeString("zh-CN", { hour12: false }),
          },
        }));
      }
      setSheinToast(`演示模拟：查询确认平台已接收并上架（未重复提交）`);
    });
  };

  const handleSheinFixRejected = (itemId: string, storeId: string) => {
    const key = mappingKey(itemId, storeId);
    const existing = sheinMappings[key];
    if (!existing) return;
    setSheinMappings((prev) => ({
      ...prev,
      [key]: {
        ...existing,
        publishStatus: "unpublished",
        rejectCategory: null,
        rejectField: null,
        rawErrorCode: null,
        errorMessage: null,
        failedStep: null,
        validationIssues: [],
        stepLogs: [
          ...existing.stepLogs,
          {
            step: "validation",
            status: "ok",
            time: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
            requestId: `FIX-${itemId}`,
            message: "已标记修复完成，可重新校验并提交上架。",
          },
        ],
      },
    }));
    setSheinToast(`${itemId}（${storeId}）已重置为待重新校验，可点击「确认上架（模拟）」`);
  };

  const handleSheinReplayWebhook = (itemId: string, storeId: string) => {
    const key = mappingKey(itemId, storeId);
    const existing = sheinMappings[key];
    if (!existing) return;
    const evtId = `WH-${itemId}-${storeId}-AUDIT`;
    const res = applyWebhookEvent(
      existing,
      {
        eventId: evtId,
        eventType: "product.audit_passed",
        storeId,
        localProductId: itemId,
        platformProductId: existing.spuId,
        status: existing.publishStatus,
        message: "平台审核状态通知（演示模拟）",
        timestamp: Date.now(),
        signature: "sig_demo_verified",
      },
      processedWebhookIdsRef.current
    );
    if (res.outcome === "applied") {
      setSheinMappings((prev) => ({ ...prev, [key]: res.mapping }));
      setSheinToast(`Webhook ${evtId} 已验签处理（再次点击将去重忽略）`);
    } else if (res.outcome === "ignored_duplicate") {
      setSheinToast(`Webhook ${evtId} 命中去重规则，已忽略（计数未重复变化）`);
    } else {
      setSheinToast(`Webhook 未应用：${res.outcome}`);
    }
  };
  const [inspected, setInspected] = useState<{
    item: ProductItem;
    allowPublish?: boolean;
    zIndex?: number;
  } | null>(null);

  const openProductDetail = (
    item: ProductItem,
    opts?: { allowPublish?: boolean; zIndex?: number }
  ) => {
    setInspected({ item, allowPublish: opts?.allowPublish, zIndex: opts?.zIndex });
  };

  useEffect(() => {
    fetch("/snapshot.json")
      .then((r) => r.json())
      .then((d: BootstrapData) => {
        setData(d);
        setShops(d.shops.cards);
        setFocusedShop(d.shops.cards[0]?.id ?? null);
      });
  }, []);

  // 统一数据源：50 款基线 + 会话内新建上新任务（全部计入总数、流水线、商品库、审批中心）
  const items = useMemo<ProductItem[]>(() => {
    if (!data) return [];
    const base = data.products.map((p) => {
      const rec = approvals[p.id];
      const season = evaluateSeasonWindow(p.theme, p.reason, p.stage);
      const promoted = Boolean(offSeasonPromoted[p.id]);
      const normStageLabel = p.stage_label === "已导出" ? "待上架" : p.stage_label;
      const normStatusLabel = p.status_label === "已导出" ? "已通过/待上架" : p.status_label;

      if (rec && p.decision === "hold") {
        return {
          ...p,
          reason: season ? season.summaryText : p.reason,
          decision: rec.result === "通过" ? ("pass" as const) : ("block" as const),
          stage_label: rec.result === "通过" ? "待上架" : normStageLabel,
          status_label: rec.result === "通过" ? "已通过/待上架" : "已拦截/已驳回",
          in_season_pool: false,
          season_assessment: season,
        };
      }

      if (p.decision === "hold" && season?.tier === "too_far") {
        if (promoted) {
          return {
            ...p,
            reason: `运营已确认反季小批量上架 · 待人工审批（目标：${season.festival}，常规备货：${season.prepWindowLabel}）`,
            stage_label: "季节窗口",
            status_label: "待审批",
            in_season_pool: false,
            season_assessment: season,
          };
        }
        return {
          ...p,
          reason: season.summaryText,
          stage_label: "季节待上架",
          status_label: "季节待上架",
          in_season_pool: true,
          season_assessment: season,
        };
      }

      if (p.decision === "hold" && season) {
        return {
          ...p,
          reason: season.summaryText,
          stage_label: normStageLabel,
          status_label: normStatusLabel,
          in_season_pool: false,
          season_assessment: season,
        };
      }

      return normStageLabel !== p.stage_label || normStatusLabel !== p.status_label
        ? { ...p, stage_label: normStageLabel, status_label: normStatusLabel, season_assessment: season }
        : p;
    });
    const added: ProductItem[] = intakeTasks.map((t) => {
      const rec = approvals[t.id];
      const baseDecision: "hold" | "pass" | "block" =
        t.stage === "待上架" || t.stage === "已上架" ? "pass" : t.stage === "已拦截" ? "block" : "hold";
      const decision: "hold" | "pass" | "block" = rec
        ? rec.result === "通过"
          ? "pass"
          : "block"
        : baseDecision;
      const stageLabel =
        decision === "pass"
          ? "待上架"
          : decision === "block"
          ? "已拦截"
          : "人工审批";
      return {
        id: t.id,
        group: "intake",
        expected: decision,
        decision,
        risk_level: t.risk,
        stage: "intake",
        stage_label: stageLabel,
        status_label: decision === "pass" ? "已通过/待上架" : decision === "block" ? "已拦截/已驳回" : "待审批",
        risk_badge: t.risk === "high" ? "高风险" : t.risk === "medium" ? "中风险" : "低风险",
        reason: `${t.title}${t.price_yuan ? ` · ¥${t.price_yuan}` : ""} · ${t.note}`,
        theme: t.theme || "日常",
        style: t.source,
        size: t.size || "150x210cm",
        material: t.material || "涤纶",
        cost_cents: t.price_yuan ? Math.round((t.price_yuan * 100) / 2.2) : 1200,
        image_file: t.image_file || "E33_新年烟花.jpg",
        image_url: t.image_url,
        package: t.package ?? { title: t.title },
      };
    });
    return [...added, ...base];
  }, [data, approvals, offSeasonPromoted, intakeTasks]);

  const counts = useMemo(() => {
    const passItems = items.filter((i) => i.decision === "pass");
    const publishedCount = passItems.filter((it) =>
      ALL_STORES.some((s) => publishEntries[`${it.id}__${s}`]?.status === "published")
    ).length;
    const readyCount = passItems.length - publishedCount;
    const seasonPoolCount = items.filter((i) => i.in_season_pool).length;
    return {
      exported: readyCount,
      published: publishedCount,
      blocked: items.filter((i) => i.decision === "block").length,
      held: items.filter((i) => i.decision === "hold" && !i.in_season_pool).length,
      seasonPool: seasonPoolCount,
    };
  }, [items, publishEntries]);

  // 实时联动：已分配商品列表同步包含所有会话内「已上架」回执，且明确区分「已上架」与基线「待上架」
  const liveAssignments = useMemo(() => {
    const base = (data?.shops.assignments ?? []).map((row) => {
      const key = `${String(row["商品编号"])}__${String(row["店铺"])}`;
      const isPub = publishEntries[key]?.status === "published";
      return { ...row, 状态: isPub ? "已上架" : "待上架" };
    });
    const publishedList = Object.values(publishEntries).filter((e) => e.status === "published");
    if (publishedList.length === 0) return base;
    const baseKeys = new Set(base.map((r) => `${String(r["商品编号"])}__${String(r["店铺"])}`));
    const added = publishedList
      .filter((e) => !baseKeys.has(`${e.productId}__${e.store}`))
      .map((e) => ({
        店铺: e.store,
        商品编号: e.productId,
        标题: e.title,
        "价格（分）": e.priceYuan * 100,
        状态: "已上架",
      }));
    return [...added, ...base];
  }, [data, publishEntries]);

  // 实时联动：店铺进度直接以 liveAssignments 为唯一数据源，并同步设置页每日目标
  const liveShops = useMemo(() => {
    const publishedList = Object.values(publishEntries).filter((e) => e.status === "published");
    const perShopCap = shops.length > 0 ? Math.max(1, Math.round(appSettings.dailyGoal / shops.length)) : 20;
    return shops.map((s) => {
      const assignedCnt = liveAssignments.filter((r) => String(r["店铺"]) === s.id).length;
      const newAllocated = Math.max(s.allocated, assignedCnt);
      const effectiveCap = s.is_demo_bound ? s.daily_cap : perShopCap;
      const hits = publishedList.filter((e) => e.store === s.id);
      const newEvents = hits.map((e) => ({
        time: e.publishedAt || "",
        tone: "green" as const,
        title: `已上架：${e.productId}`,
        detail: `${e.title} · 回执 ${e.receiptId}（演示模拟）`,
      }));
      return {
        ...s,
        daily_cap: effectiveCap,
        allocated: newAllocated,
        progress_pct: effectiveCap > 0 ? Math.min(100, Math.round((100 * newAllocated) / effectiveCap)) : s.progress_pct,
        events: newEvents.length > 0 ? [...newEvents, ...s.events] : s.events,
      };
    });
  }, [shops, liveAssignments, publishEntries, appSettings.dailyGoal]);

  // 实时联动：SHEIN 适配层今日剩余额度随会话内「已上架」回执同步扣减
  const liveSheinProfiles = useMemo(() => {
    const publishedList = Object.values(publishEntries).filter((e) => e.status === "published");
    if (publishedList.length === 0) return sheinProfiles;
    const out: typeof sheinProfiles = {};
    Object.entries(sheinProfiles).forEach(([sid, prof]) => {
      const hits = publishedList.filter((e) => e.store === sid).length;
      out[sid] = hits > 0 ? { ...prof, remainingQuota: Math.max(0, prof.remainingQuota - hits) } : prof;
    });
    return out;
  }, [sheinProfiles, publishEntries]);

  const preferredStoresByProduct = useMemo(() => {
    const map: Record<string, string[]> = {};
    intakeTasks.forEach((t) => {
      map[t.id] = t.stores;
    });
    return map;
  }, [intakeTasks]);

  const onPromoteSeasonItem = (id: string) => {
    setOffSeasonPromoted((prev) => ({ ...prev, [id]: true }));
    setHighlightedTaskIds((prev) => (prev.includes(id) ? prev : [id, ...prev]));
  };

  const onApprove = (id: string, result: "通过" | "驳回") => {
    const target = items.find((p) => p.id === id);
    if (!target || target.decision !== "hold" || target.in_season_pool) return; // 合规红线：高风险拦截款及未确认的季节暂缓款不可直接放行
    setApprovals((prev) => ({
      ...prev,
      [id]: { product_id: id, result, approver: "运营审批人", reason: "", decided_at: new Date().toLocaleTimeString("zh-CN", { hour12: false }) },
    }));
    // Sync intakeTask stage if this ID belongs to a newly confirmed intake item
    setIntakeTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              stage: result === "通过" ? "待上架" : "已拦截",
              note: result === "通过" ? "人工审批通过，待确认上架" : "人工审批驳回",
            }
          : t
      )
    );
  };

  const onBatchApprove = (ids: string[], result: "通过" | "驳回") => {
    const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const eligibleIds = ids.filter((id) => items.find((p) => p.id === id)?.decision === "hold");
    if (eligibleIds.length === 0) return;
    setApprovals((prev) => {
      const next = { ...prev };
      eligibleIds.forEach((id) => {
        next[id] = { product_id: id, result, approver: "运营审批人", reason: "批量审批", decided_at: now };
      });
      return next;
    });
    const idSet = new Set(eligibleIds);
    setIntakeTasks((prev) =>
      prev.map((t) =>
        idSet.has(t.id)
          ? {
              ...t,
              stage: result === "通过" ? "待上架" : "已拦截",
              note: result === "通过" ? "批量审批通过，待确认上架" : "批量审批驳回",
            }
          : t
      )
    );
  };

  const onOpenPublish = (list: ProductItem[]) => {
    const eligible = list.filter((it) => it.decision === "pass");
    const skipped = list.length - eligible.length;
    setPublishQueue({ items: eligible, skipped });
  };

  const onUpdatePublishEntries = (entries: StorePublishEntry[]) => {
    setPublishEntries((prev) => {
      const next = { ...prev };
      entries.forEach((e) => {
        next[`${e.productId}__${e.store}`] = e;
      });
      return next;
    });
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
            complianceRules={{
              ipBlacklist: appSettings.ipBlacklist,
              bannedWords: appSettings.bannedWords,
              whitelist: appSettings.whitelist,
            }}
            hasDecisions={approvalRecords.length > 0}
            onApprove={onApprove}
            onResetApprovals={() => { setApprovals({}); setOffSeasonPromoted({}); }}
            onCreateTasks={(ts) => {
              // 不立即跳转审批中心：先在首页打开上新实时流程弹窗，逐项真实状态迁移推进
              pipelineCancelRef.current.cancelled = true;
              const token = { cancelled: false };
              pipelineCancelRef.current = token;
              const initial: PipelineBatchState = {
                ...buildInitialPipelineBatch(ts),
                llmSnapshot: activeLlmConfig
                  ? {
                      source: "custom",
                      provider:
                        LLM_PRESETS.find((p) => p.id === activeLlmConfig.provider)?.label ?? "自定义",
                      textModel: activeLlmConfig.textModel,
                      visionModel: activeLlmConfig.visionModel,
                    }
                  : {
                      source: "default",
                      textModel: data.text_model,
                      visionModel: data.vision_model,
                    },
              };
              setPipelineBatch(initial);
              setPipelineMinimized(false);
              void runRealIntakeBatch(
                initial,
                {
                  onUpdate: (nextBatch) => {
                    setPipelineBatch(nextBatch);
                  },
                  onItemComplete: (doneTask) => {
                    setIntakeTasks((prev) => {
                      const idx = prev.findIndex((p) => p.id === doneTask.id);
                      if (idx >= 0) {
                        const copy = [...prev];
                        copy[idx] = doneTask;
                        return copy;
                      }
                      return [doneTask, ...prev];
                    });
                  },
                },
                () => token.cancelled,
                {
                  ipBlacklist: appSettings.ipBlacklist,
                  bannedWords: appSettings.bannedWords,
                  whitelist: appSettings.whitelist,
                }
              );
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
            onInspectProduct={(it) => openProductDetail(it)}
          />
        )}
        {active === "shops" && (
          <ShopsPage
            shops={liveShops}
            items={items}
            intakeTasks={intakeTasks}
            publishEntries={publishEntries}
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
            assignments={liveAssignments}
            sheinProfiles={liveSheinProfiles}
            onReauthShop={handleReauthShop}
            onInspectProduct={(it) => openProductDetail(it)}
          />
        )}
        {active === "library" && (
          <LibraryPage
            items={items}
            initialFilter={libFilter}
            publishEntries={publishEntries}
            onRequestPublish={onOpenPublish}
            onInspectProduct={(it, opts) => openProductDetail(it, opts)}
          />
        )}
        {active === "tasks" && (
          <TaskCenterPage
            items={items}
            intakeTasks={intakeTasks}
            counts={counts}
            publishEntries={publishEntries}
            assignments={liveAssignments}
            sheinMappings={sheinMappings}
            highlightedIds={highlightedTaskIds}
            onClearHighlight={() => setHighlightedTaskIds([])}
            onGoApproval={() => setActive("approval")}
            onRequestPublish={onOpenPublish}
            onInspectProduct={(it, opts) => openProductDetail(it, opts)}
            onAdvanceIntake={(id) =>
              setIntakeTasks((prev) =>
                prev.map((t) => {
                  const idx = STAGE_ORDER.indexOf(t.stage);
                  return t.id === id && idx >= 0 && idx < STAGE_ORDER.length - 1 ? { ...t, stage: STAGE_ORDER[idx + 1] } : t;
                })
              )
            }
            onUpdateIntake={(id, patch) => {
              const target = intakeTasks.find((t) => t.id === id);
              setIntakeTasks((prev) =>
                prev.map((t) => (t.id === id ? { ...t, ...patch, user_edited: true } : t))
              );
              const nextStores = patch.stores ?? target?.stores ?? [];
              const nextTitle = patch.title ?? target?.title ?? id;
              const nextPrice = patch.price_yuan ?? target?.price_yuan ?? 28;
              if (patch.stage === "已上架" && nextStores.length > 0) {
                const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
                const stamp = Date.now().toString().slice(-5);
                setPublishEntries((prev) => {
                  const next = { ...prev };
                  ALL_STORES.forEach((s) => {
                    if (!nextStores.includes(s)) delete next[`${id}__${s}`];
                  });
                  nextStores.forEach((store, idx) => {
                    const key = `${id}__${store}`;
                    if (next[key]?.status !== "published") {
                      next[key] = {
                        productId: id,
                        store,
                        status: "published",
                        title: nextTitle,
                        priceYuan: nextPrice,
                        publishedAt: now,
                        receiptId: `DEMO-${stamp}-${String(idx + 1).padStart(2, "0")}`,
                      };
                    }
                  });
                  return next;
                });
              } else if (patch.stage && patch.stage !== "已上架") {
                setPublishEntries((prev) => {
                  const next = { ...prev };
                  ALL_STORES.forEach((s) => {
                    delete next[`${id}__${s}`];
                  });
                  return next;
                });
              }
            }}
            onOpenShop={(sid) => {
              setFocusedShop(sid);
              setActive("shops");
            }}
          />
        )}
        {active === "approval" && (
          <ApprovalPage
            items={items}
            counts={counts}
            records={approvalRecords}
            intakeTasks={intakeTasks}
            citations={data.compliance.citations}
            assignments={liveAssignments}
            publishEntries={publishEntries}
            batchPassEnabled={appSettings.batchPass}
            highlightedIds={highlightedTaskIds}
            onClearHighlight={() => setHighlightedTaskIds([])}
            onApprove={onApprove}
            onBatchApprove={onBatchApprove}
            onReset={() => { setApprovals({}); setOffSeasonPromoted({}); }}
          />
        )}
        {active === "compliance" && (
          <CompliancePage
            data={data.compliance}
            items={items}
            onInspectProduct={(it) => openProductDetail(it)}
          />
        )}
        {active === "settings" && (
          <SettingsPage
            readonly={data.readonly}
            visionModel={data.vision_model}
            textModel={data.text_model}
            shops={liveShops}
            counts={counts}
            settings={appSettings}
            onUpdateSettings={(patch) => setAppSettings((prev) => ({ ...prev, ...patch }))}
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
            activeLlmConfig={activeLlmConfig}
            onSaveLlmConfig={(cfg) => setActiveLlmConfig(cfg)}
            onResetLlmConfig={() => setActiveLlmConfig(null)}
            onClearLlmKey={() => setActiveLlmConfig(null)}
          />
        )}
      </main>
      {pipelineBatch && (
        <IntakePipelineModal
          batch={pipelineBatch}
          minimized={pipelineMinimized}
          onMinimize={() => setPipelineMinimized(true)}
          onRestore={() => setPipelineMinimized(false)}
          onDismiss={() => setPipelineBatch(null)}
          onGoApproval={(manualIds) => {
            setHighlightedTaskIds(manualIds);
            setPipelineBatch(null);
            setPipelineMinimized(false);
            setActive("approval");
          }}
          onGoResults={(filter) => {
            setLibFilter(filter);
            setPipelineBatch(null);
            setPipelineMinimized(false);
            setActive("library");
          }}
          onInspectItem={(pipeItem) => {
            const t = pipeItem.task;
            const decision =
              pipeItem.finalDecision ??
              (pipeItem.status === "blocked" ? "block" : pipeItem.status === "done" ? "pass" : "hold");
            const stageLabel =
              decision === "block"
                ? "合规预检"
                : decision === "pass"
                ? "待上架"
                : pipeItem.steps[pipeItem.currentStepIndex]?.name || "人工审批";
            openProductDetail(
              {
                id: t.id,
                group: "intake",
                expected: decision,
                decision,
                risk_level: t.risk,
                stage: "intake",
                stage_label: stageLabel,
                status_label: decision === "pass" ? "已通过/待上架" : decision === "block" ? "已拦截/已驳回" : "待审批",
                risk_badge: t.risk === "high" ? "高风险" : t.risk === "medium" ? "中风险" : "低风险",
                reason: pipeItem.reason || t.note || "实时流程执行中",
                theme: t.theme || "日常",
                style: t.source,
                size: t.size || "150x210cm",
                material: t.material || "涤纶",
                cost_cents: t.price_yuan ? Math.round((t.price_yuan * 100) / 2.2) : 1200,
                image_file: t.image_file || "E33_新年烟花.jpg",
                image_url: t.image_url,
                package: pipeItem.generatedPackage ?? t.package ?? { title: t.title },
              },
              { zIndex: 150 }
            );
          }}
        />
      )}
      {inspected && (() => {
        const liveItem = items.find((i) => i.id === inspected.item.id) ?? inspected.item;
        const pubCnt = ALL_STORES.filter(
          (s) => publishEntries[`${liveItem.id}__${s}`]?.status === "published"
        ).length;
        const canPub = Boolean(inspected.allowPublish && liveItem.decision === "pass" && pubCnt < 6);
        return (
          <ProductDetailDrawer
            item={liveItem}
            intakeTask={intakeTasks.find((t) => t.id === liveItem.id) ?? null}
            approvalRecord={approvals[liveItem.id] ?? null}
            citations={data.compliance.citations}
            assignments={liveAssignments}
            publishEntries={publishEntries}
            sheinMappings={sheinMappings}
            sheinProfiles={liveSheinProfiles}
            onSheinPublish={handleSheinPublish}
            onSheinResolveConfirm={handleSheinResolveConfirm}
            onSheinFixRejected={handleSheinFixRejected}
            onSheinReplayWebhook={handleSheinReplayWebhook}
            zIndex={inspected.zIndex}
            onClose={() => setInspected(null)}
            onPromoteSeasonItem={(id) => {
              onPromoteSeasonItem(id);
              setInspected(null);
            }}
            onApprove={
              liveItem.decision === "hold" && !liveItem.in_season_pool && items.some((i) => i.id === liveItem.id)
                ? (id, res) => {
                    onApprove(id, res);
                    setInspected(null);
                  }
                : undefined
            }
            extraFooter={
              canPub ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setInspected(null);
                    onOpenPublish([liveItem]);
                  }}
                >
                  {pubCnt > 0 ? "上架至其他店" : "自动上架"}
                </button>
              ) : undefined
            }
          />
        );
      })()}
      {publishQueue && (
        <PublishModal
          candidates={publishQueue.items}
          skippedCount={publishQueue.skipped}
          preferredStoresByProduct={preferredStoresByProduct}
          sheinProfiles={liveSheinProfiles}
          existingMap={publishEntries}
          onUpdateEntries={onUpdatePublishEntries}
          onClose={() => setPublishQueue(null)}
        />
      )}
      {sheinToast && (
        <div
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            zIndex: 200,
            padding: "10px 18px",
            borderRadius: 999,
            background: "rgba(28, 28, 48, 0.92)",
            color: "#fff",
            fontSize: 13,
            fontWeight: 700,
            boxShadow: "0 12px 32px rgba(28, 28, 48, 0.28)",
          }}
        >
          {sheinToast}
        </div>
      )}
    </div>
  );
}
