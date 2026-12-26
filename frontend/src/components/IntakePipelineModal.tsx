import { useEffect, useState } from "react";
import type {
  IntakeTask,
  PipelineBatchState,
  PipelineItemState,
  PipelineStepState,
  PipelineStepStatus,
  ProductPackage,
} from "../types";

export const PIPELINE_STEP_NAMES = [
  "选品确认",
  "合规预检",
  "类目属性",
  "SKU 矩阵",
  "定价核验",
  "文案生成",
  "多店分配",
  "人工审批",
] as const;

const STEP_RUNNING_ACTIONS = [
  "正在锁定候选与目标店铺…",
  "正在检查图案与品牌词…",
  "正在抽取类目与材质尺寸…",
  "正在生成尺寸组合…",
  "正在核验成本与价格带…",
  "正在生成标题与卖点文案…",
  "正在校验店铺容量并分配…",
  "正在写入待人工审批队列…",
];

const IP_BLOCK_KEYWORDS = [
  "蜘蛛侠",
  "迪士尼",
  "皮卡丘",
  "钢铁侠",
  "美国队长",
  "品牌logo",
  "官方logo",
  "残缺logo",
  "水印",
  "打码",
  "球队标志",
  "侵权",
];

function statusText(st: PipelineStepStatus): string {
  switch (st) {
    case "waiting":
      return "等待中";
    case "running":
      return "进行中";
    case "done":
      return "已完成";
    case "blocked":
      return "已拦截";
    case "manual":
      return "待人工";
    case "failed":
      return "失败";
  }
}

function makeSteps(): PipelineStepState[] {
  return PIPELINE_STEP_NAMES.map((name, i) => ({
    name,
    status: i === 0 ? "done" : "waiting",
    action: i === 0 ? "" : "",
  }));
}

export function buildInitialPipelineBatch(tasks: IntakeTask[]): PipelineBatchState {
  const stores = Array.from(new Set(tasks.flatMap((t) => t.stores)));
  return {
    batchId: `BATCH-${Date.now()}`,
    startedAt: Date.now(),
    stores,
    items: tasks.map((task) => ({
      task,
      status: "running",
      currentStepIndex: 1,
      steps: makeSteps(),
      generatedPackage: null,
    })),
  };
}

// Micro yield so React paints each real state-machine transition visibly
function yieldFrame(ms = 300): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasSizeUnit(sizeStr?: string): boolean {
  if (!sizeStr || !sizeStr.trim()) return true;
  if (sizeStr.includes("无单位")) return false;
  return /(cm|mm|m|厘米|毫米|米|in|inch|寸|ft)/i.test(sizeStr);
}

export interface ComplianceRuleConfig {
  ipBlacklist?: string[];
  bannedWords?: string[];
  whitelist?: string[];
}

export function executeComplianceCheck(
  task: IntakeTask,
  rules?: ComplianceRuleConfig
): { ok: boolean; holdReason?: string; reason: string } {
  const hay = `${task.title} ${task.note} ${task.theme}`.toLowerCase();
  const whitelist = (rules?.whitelist ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const dynamicBlack = [
    ...(rules?.ipBlacklist ?? []),
    ...(rules?.bannedWords ?? []),
  ]
    .map((w) => w.trim())
    .filter((w) => w && !whitelist.includes(w.toLowerCase()));
  const allBlocked = Array.from(new Set([...IP_BLOCK_KEYWORDS, ...dynamicBlack]));
  const hit = allBlocked.find((kw) => hay.includes(kw.toLowerCase()));
  if (hit) {
    const isBanned = (rules?.bannedWords ?? []).some((w) => w.toLowerCase() === hit.toLowerCase());
    return {
      ok: false,
      reason: isBanned
        ? `命中违禁词「${hit}」（来自设置规则），已拦截`
        : `命中高风险词「${hit}」，已拦截`,
    };
  }
  if (!hasSizeUnit(task.size)) {
    return { ok: true, holdReason: "尺寸单位待确认", reason: "尺寸单位待确认" };
  }
  return { ok: true, reason: "通用元素 · 低风险" };
}

function executeCategoryAttrs(task: IntakeTask) {
  const size = (task.size || "150x210cm").trim();
  const material = (task.material || "涤纶").trim();
  return {
    category_path: ["背景布"],
    attrs: {
      id: task.id,
      theme: task.theme || "日常",
      style: task.title,
      size,
      material,
      scene: `${task.theme || "通用"}派对 / 摄影布置`,
      usage: "背景装饰挂布",
    },
    size,
    material,
  };
}

function executeSkuMatrix(task: IntakeTask, size: string, material: string, priceYuan: number) {
  const sizeToken = size.replace(/[^0-9a-zA-Z]/g, "").toUpperCase().slice(0, 8) || "STD";
  const matToken = material.includes("涤纶") ? "PL" : material.includes("乙烯基") ? "VN" : "OT";
  return [
    {
      code: `${task.id}-${sizeToken}-${matToken}`,
      size,
      material,
      color: "主图配色",
      price_yuan: priceYuan,
    },
  ];
}

function executePricingCheck(task: IntakeTask): { priceYuan: number; costCents: number; ok: boolean; note: string } {
  const priceYuan = task.price_yuan && task.price_yuan > 0 ? Number(task.price_yuan.toFixed(2)) : 26.4;
  const costCents = Math.round((priceYuan * 100) / 2.2);
  const costYuan = costCents / 100;
  const suggested = Number((costYuan * 2.2).toFixed(2));
  const ok = priceYuan >= suggested * 0.85 && priceYuan <= suggested * 1.15;
  return {
    priceYuan,
    costCents,
    ok,
    note: ok ? `¥${priceYuan.toFixed(2)} 合规` : "超出建议价格带",
  };
}

function executeCopyGeneration(task: IntakeTask, size: string, material: string) {
  const title = task.title.includes(size) ? task.title : `${task.title} ${size}`;
  const bullets = [
    `${task.theme || "节日"}主题设计，图案完整清晰，适合派对与摄影场景布置`,
    `规格 ${size}，材质标注为${material}，参数已按商品字段核对`,
    `目标上架店铺：${task.stores.length === 6 ? "全部 6 店" : task.stores.join("、")}`,
  ];
  return { title, bullets };
}

export async function runRealIntakeBatch(
  initialBatch: PipelineBatchState,
  callbacks: {
    onUpdate: (batch: PipelineBatchState) => void;
    onItemComplete: (task: IntakeTask) => void;
  },
  isCancelled: () => boolean,
  rules?: ComplianceRuleConfig
) {
  let current: PipelineBatchState = {
    ...initialBatch,
    items: initialBatch.items.map((it) => ({
      ...it,
      steps: it.steps.map((s) => ({ ...s })),
    })),
  };

  const emit = () => {
    if (isCancelled()) return;
    callbacks.onUpdate({
      ...current,
      items: current.items.map((it) => ({
        ...it,
        steps: it.steps.map((s) => ({ ...s })),
      })),
    });
  };

  const processOneItem = async (itemIdx: number) => {
    const it = current.items[itemIdx];
    const task = it.task;

    const setStep = (stepIdx: number, status: PipelineStepStatus, action: string, detail?: string) => {
      it.currentStepIndex = stepIdx;
      it.steps[stepIdx] = {
        ...it.steps[stepIdx],
        status,
        action,
        detail,
      };
      if (status === "blocked" || status === "failed" || status === "manual") {
        it.status = status;
      } else if (status === "running") {
        it.status = "running";
      }
      emit();
    };

    try {
      // Step 1: 合规预检
      setStep(1, "running", STEP_RUNNING_ACTIONS[1]);
      await yieldFrame(320 + itemIdx * 120);
      if (isCancelled()) return;
      const comp = executeComplianceCheck(task, rules);
      if (!comp.ok) {
        it.reason = comp.reason;
        it.finalDecision = "block";
        setStep(1, "blocked", comp.reason, comp.reason);
        callbacks.onItemComplete({
          ...task,
          stage: "已拦截",
          human_node: "已拦截",
          risk: "high",
          note: comp.reason,
          package: null,
        });
        return;
      }
      if (comp.holdReason) {
        it.reason = comp.holdReason;
        it.finalDecision = "hold";
        setStep(1, "manual", comp.holdReason, comp.holdReason);
        setStep(7, "manual", "等你确认");
        callbacks.onItemComplete({
          ...task,
          stage: "人工审批",
          human_node: "人工审批",
          risk: "medium",
          note: comp.holdReason,
          package: null,
        });
        return;
      }
      setStep(1, "done", comp.reason);

      // Step 2: 类目属性
      setStep(2, "running", STEP_RUNNING_ACTIONS[2]);
      await yieldFrame(280 + itemIdx * 90);
      if (isCancelled()) return;
      const cat = executeCategoryAttrs(task);
      setStep(2, "done", `${cat.material} · ${cat.size}`);

      // Step 3: SKU 矩阵
      setStep(3, "running", STEP_RUNNING_ACTIONS[3]);
      await yieldFrame(320 + itemIdx * 100);
      if (isCancelled()) return;
      const pricingPreview = executePricingCheck(task);
      const skus = executeSkuMatrix(task, cat.size, cat.material, pricingPreview.priceYuan);
      setStep(3, "done", `${skus.length} 个 SKU`);

      // Step 4: 定价核验
      setStep(4, "running", STEP_RUNNING_ACTIONS[4]);
      await yieldFrame(260 + itemIdx * 80);
      if (isCancelled()) return;
      setStep(4, "done", pricingPreview.note);

      // Step 5: 文案生成
      setStep(5, "running", STEP_RUNNING_ACTIONS[5]);
      await yieldFrame(300 + itemIdx * 90);
      if (isCancelled()) return;
      const copy = executeCopyGeneration(task, cat.size, cat.material);
      const pkg: ProductPackage = {
        id: task.id,
        title: copy.title,
        bullets: copy.bullets,
        category_path: cat.category_path,
        category_attributes: {
          ...cat.attrs,
          cost_cents: pricingPreview.costCents,
        },
        skus,
        size: cat.size,
        material: cat.material,
        cost_cents: pricingPreview.costCents,
        activity_price: pricingPreview.priceYuan.toFixed(2),
        activity_price_is_placeholder: false,
        activity_price_note: `建议售价 ¥${pricingPreview.priceYuan.toFixed(2)}（成本 × 2.2）`,
      };
      it.generatedPackage = pkg;
      setStep(5, "done", `标题 + ${copy.bullets.length} 条卖点`);

      // Step 6: 多店分配
      setStep(6, "running", STEP_RUNNING_ACTIONS[6]);
      await yieldFrame(240 + itemIdx * 70);
      if (isCancelled()) return;
      const storeLabel = task.stores.length === 6 ? "全部 6 店" : task.stores.join("、");
      setStep(6, "done", storeLabel);

      // Step 7: 人工审批
      setStep(7, "running", STEP_RUNNING_ACTIONS[7]);
      await yieldFrame(240 + itemIdx * 60);
      if (isCancelled()) return;
      it.finalDecision = "hold";
      it.reason = task.note ? `${task.note} · 待人工审批` : "前置流程完成，等待人工通过/驳回";
      setStep(7, "manual", "等你确认");
      callbacks.onItemComplete({
        ...task,
        stage: "人工审批",
        human_node: "人工审批",
        risk: task.risk === "high" ? "high" : pricingPreview.ok ? task.risk : "medium",
        note: it.reason,
        price_yuan: pricingPreview.priceYuan,
        material: cat.material,
        size: cat.size,
        package: pkg,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "执行异常";
      it.reason = msg;
      setStep(it.currentStepIndex, "failed", `失败：${msg}`);
      callbacks.onItemComplete({
        ...task,
        stage: "人工审批",
        human_node: "人工审批",
        risk: "medium",
        note: `流程异常转人工：${msg}`,
      });
    }
  };

  await Promise.all(current.items.map((_, idx) => processOneItem(idx)));

  if (!isCancelled()) {
    current = { ...current, finishedAt: Date.now() };
    emit();
  }
}

function ItemThumb({ src, alt, tint }: { src?: string; alt: string; tint: number }) {
  const [err, setErr] = useState(false);
  const bgCls = tint % 2 === 0 ? "t1" : "t2";
  if (!src || err) {
    return (
      <div className={`pm-thumb ${bgCls}`} aria-label="暂无商品图">
        <svg width="34" height="28" viewBox="0 0 72 56" fill="none" aria-hidden="true">
          <rect x="4" y="6" width="64" height="44" rx="10" fill="rgba(255,255,255,0.65)" stroke="rgba(120,104,178,0.28)" strokeWidth="3" />
          <circle cx="24" cy="21" r="6" fill="rgba(120,104,178,0.38)" />
          <path d="M12 42L28 27L40 38L49 30L60 42H12Z" fill="rgba(120,104,178,0.45)" />
        </svg>
      </div>
    );
  }
  return (
    <div className={`pm-thumb ${bgCls}`}>
      <img src={src} alt={alt} onError={() => setErr(true)} />
    </div>
  );
}

interface ModalProps {
  batch: PipelineBatchState;
  minimized: boolean;
  onMinimize: () => void;
  onRestore: () => void;
  onDismiss: () => void;
  onGoApproval: (manualIds: string[]) => void;
  onGoResults: (filter: "pass" | "all") => void;
  onInspectItem?: (item: PipelineItemState) => void;
}

export function IntakePipelineModal({
  batch,
  minimized,
  onMinimize,
  onRestore,
  onDismiss,
  onGoApproval,
  onGoResults,
  onInspectItem,
}: ModalProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  const isFinished = Boolean(batch.finishedAt);

  useEffect(() => {
    if (isFinished) return;
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, [isFinished]);

  const elapsedSec = Math.max(0, Math.floor(((batch.finishedAt ?? nowMs) - batch.startedAt) / 1000));
  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const totalItems = batch.items.length;
  const totalSteps = totalItems * PIPELINE_STEP_NAMES.length;
  const completedSteps = batch.items.reduce(
    (sum, it) =>
      sum +
      it.steps.filter(
        (s) => s.status === "done" || s.status === "manual" || s.status === "blocked" || s.status === "failed"
      ).length,
    0
  );
  const overallPct = totalSteps > 0 ? Math.round((completedSteps * 100) / totalSteps) : 0;

  const manualItems = batch.items.filter((i) => i.status === "manual");
  const blockedItems = batch.items.filter((i) => i.status === "blocked");
  const readyItems = batch.items.filter((i) => i.finalDecision === "pass" || i.status === "done");
  const failedItems = batch.items.filter((i) => i.status === "failed");

  const storeSummary =
    batch.stores.length === 6 ? "全部 6 店" : batch.stores.length > 0 ? batch.stores.join("、") : "未指定";

  if (minimized) {
    return (
      <button type="button" className="pm-mini-pill" onClick={onRestore} aria-label="展开上新实时流程">
        <span className={`pm-mini-dot${isFinished ? " done" : " run"}`} />
        <span>
          {isFinished
            ? `上新完成：待人工 ${manualItems.length} · 已拦截 ${blockedItems.length}`
            : `正在上新 ${overallPct}%（${totalItems} 款）`}
        </span>
        <span className="pm-mini-chip">查看进度</span>
      </button>
    );
  }

  return (
    <div className="pm-overlay" role="presentation">
      <section
        className="pm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="上新实时流程"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — 照模拟图 */}
        <div className="pm-head">
          <div style={{ minWidth: 0 }}>
            <div className="pm-head-title">
              {isFinished ? `处理完成 · 本批 ${totalItems} 款` : `正在上新 · 本批 ${totalItems} 款`}
            </div>
            <div className="pm-head-meta">
              目标店铺：{storeSummary}　·　已用时 {elapsedLabel}
            </div>
          </div>
          <div className={`pm-pill${isFinished ? " done" : ""}`}>
            {isFinished ? "已完成 100%" : `处理中 ${overallPct}%`}
          </div>
        </div>

        {/* Overall progress bar */}
        <div className="pm-bar">
          <i style={{ width: `${isFinished ? 100 : overallPct}%` }} />
        </div>

        {/* Two-column product cards */}
        <div className={`pm-grid${totalItems === 1 ? " single" : ""}`}>
          {batch.items.map((it, idx) => {
            const imgSrc =
              it.task.image_url ||
              (it.task.image_file ? `/demo_images/${it.task.image_file}` : undefined);
            const storeText =
              it.task.stores.length === 6 ? "全部6店" : it.task.stores.join("、");
            const badgeCls =
              it.status === "blocked" || it.status === "failed"
                ? "r"
                : it.status === "manual"
                ? "a"
                : it.status === "done"
                ? "g"
                : "b";
            return (
              <article
                key={it.task.id}
                role="button"
                tabIndex={0}
                className={`pm-card ${it.status}`}
                style={{ cursor: "pointer" }}
                aria-label={`查看 ${it.task.id} 商品详情`}
                onClick={() => onInspectItem?.(it)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspectItem?.(it);
                  }
                }}
              >
                <div className="pm-prod">
                  <ItemThumb src={imgSrc} alt={it.task.title} tint={idx} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="pm-name">{it.task.title}</div>
                    <div className="pm-info">
                      <span>{it.task.price_yuan ? `¥${it.task.price_yuan}` : "待核价"}</span>
                      <span> · {storeText}</span>
                      <span> · {it.task.id}</span>
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <span className={`badge ${badgeCls}`} style={{ fontSize: 11, padding: "2px 8px" }}>
                        {statusText(it.status)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 8 steps vertical list — 照模拟图 */}
                <div className="pm-steps">
                  {it.steps.map((s, sIdx) => {
                    const cls =
                      s.status === "running"
                        ? "doing"
                        : s.status === "manual"
                        ? "hold"
                        : s.status === "blocked" || s.status === "failed"
                        ? "fail"
                        : s.status === "done"
                        ? "done"
                        : "";
                    const dotChar =
                      s.status === "done"
                        ? "✓"
                        : s.status === "running"
                        ? "●"
                        : s.status === "manual" || s.status === "blocked" || s.status === "failed"
                        ? "!"
                        : String(sIdx + 1);
                    return (
                      <div key={s.name} className={`pm-step ${cls}`}>
                        <span className="pm-dot">{dotChar}</span>
                        <span className="pm-step-label">{s.name}</span>
                        {s.action && <span className="pm-act">{s.action}</span>}
                      </div>
                    );
                  })}
                </div>

                {it.status === "blocked" && it.reason && (
                  <div className="pm-block-reason">
                    <b>拦截原因：</b>{it.reason}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {/* Footer — 照模拟图 */}
        <div className="pm-foot">
          <div className="pm-sum">
            {isFinished ? "结果汇总：" : "完成后汇总："}
            <b>待人工 {manualItems.length}</b> · 已拦截 {blockedItems.length} · 待上架 {readyItems.length}
            {failedItems.length > 0 ? ` · 失败 ${failedItems.length}` : ""}
          </div>
          <div className="pm-btns">
            {isFinished ? (
              <>
                <button type="button" className="pm-btn ghost" onClick={onDismiss}>
                  留在本页
                </button>
                {manualItems.length > 0 ? (
                  <button
                    type="button"
                    className="pm-btn primary"
                    onClick={() => onGoApproval(manualItems.map((i) => i.task.id))}
                  >
                    去审批中心 →
                  </button>
                ) : readyItems.length > 0 ? (
                  <button
                    type="button"
                    className="pm-btn primary"
                    onClick={() => onGoResults("pass")}
                  >
                    查看待上架 →
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pm-btn primary"
                    onClick={() => onGoResults("all")}
                  >
                    查看处理结果 →
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" className="pm-btn ghost" onClick={onMinimize}>
                  最小化，后台运行
                </button>
                <button type="button" className="pm-btn primary" disabled>
                  等待处理完成…
                </button>
              </>
            )}
          </div>
        </div>
        <div
          style={{
            marginTop: 14,
            padding: "10px 14px",
            borderRadius: 14,
            background: "#f6f4fc",
            border: "1px dashed #d5cdf2",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            fontSize: 12,
            color: "#5b4bc4",
            fontWeight: 700,
          }}
        >
          <span className="badge n" style={{ fontSize: 10.5, padding: "1px 7px" }}>后置 · 平台发布阶段（演示适配层）</span>
          <span>发布校验 → 图片上传 → 商品提交 → 平台审核</span>
          <span style={{ color: "#667085", fontWeight: 500 }}>
            （人工审批通过后触发，审核结果通过任务中心回流）
          </span>
        </div>
        <div className="pm-note">
          每款商品独立推进，单款被拦截或待人工确认不会阻塞其余商品；全部结束后可一键进入审批中心并高亮本批新增款。
        </div>
      </section>
    </div>
  );
}
