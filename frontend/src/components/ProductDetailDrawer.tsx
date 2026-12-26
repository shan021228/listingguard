import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { DemoApprovalRecord, IntakeTask, ProductItem } from "../types";
import type { StorePublishEntry } from "./PublishModal";
import { ALL_STORES } from "../data/intake";
import { exportProductsAsCsv, exportProductsAsJson } from "../utils/exportPackage";
import type { SheinPlatformMapping, SheinScenario, SheinStoreProfile } from "../shein/types";
import { SHEIN_STATUS_LABEL } from "../shein/publishEngine";

export interface ComplianceCitation {
  编号: string;
  检查层: string;
  理由与判例: string;
  时间: string;
}

export interface ShopAssignmentRow {
  店铺: string;
  商品编号: string;
  标题: string;
  "价格（分）": number;
  状态: string;
  原因?: string;
  分配时间?: string;
}

interface Props {
  item: ProductItem;
  intakeTask?: IntakeTask | null;
  approvalRecord?: DemoApprovalRecord | null;
  citations?: ComplianceCitation[];
  assignments?: ShopAssignmentRow[];
  publishEntries?: Record<string, StorePublishEntry>;
  sheinMappings?: Record<string, SheinPlatformMapping>;
  sheinProfiles?: Record<string, SheinStoreProfile>;
  onSheinPublish?: (item: ProductItem, storeId: string, scenario: SheinScenario) => void;
  onSheinResolveConfirm?: (itemId: string, storeId: string) => void;
  onSheinFixRejected?: (itemId: string, storeId: string) => void;
  onSheinReplayWebhook?: (itemId: string, storeId: string) => void;
  onClose: () => void;
  onApprove?: (id: string, result: "通过" | "驳回") => void;
  onPromoteSeasonItem?: (id: string) => void;
  queueInfo?: { index: number; total: number } | null;
  extraFooter?: ReactNode;
  zIndex?: number;
}

type StepStatus = "done" | "current" | "blocked" | "pending";

function UnifiedImagePlaceholder() {
  return (
    <div className="img-fallback" aria-label="暂无商品图">
      <svg width="72" height="56" viewBox="0 0 72 56" fill="none" aria-hidden="true">
        <rect x="4" y="6" width="64" height="44" rx="10" fill="#ece9f9" stroke="#cfc8ec" strokeWidth="2" />
        <circle cx="24" cy="21" r="6" fill="#c7bfe8" />
        <path d="M12 42L28 27L40 38L49 30L60 42H12Z" fill="#b7aee2" />
      </svg>
    </div>
  );
}

function isMissingVal(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim();
  return !s || s === "缺失" || s === "（缺失）" || s === "未知" || s === "-" || s === "无";
}

function hasSizeUnit(sizeStr: string): boolean {
  if (isMissingVal(sizeStr)) return false;
  return /(cm|mm|m|厘米|毫米|米|in|inch|寸|ft)/i.test(sizeStr) && !sizeStr.includes("无单位");
}

function inferNotGeneratedReason(item: ProductItem): string {
  if (item.in_season_pool && item.season_assessment) {
    return `当前不在${item.season_assessment.festival}备货窗口，已暂缓至 ${item.season_assessment.prepWindowLabel}再评估上架；进入备货窗口后再生成 SKU 与上架文案。`;
  }
  if (item.decision === "block") {
    return `因在「${item.stage_label}」环节被拦截，流程提前终止，未进入商品包生成。`;
  }
  if (item.decision === "hold") {
    if (item.stage === "season_window" || item.stage_label === "季节窗口") {
      return "因临近目标节日截止时间被挂起待审，需人工确认是否小批量快速上架后再生成商品包。";
    }
    if (item.stage === "size_unit" || item.stage_label === "尺寸单位") {
      return "因尺寸单位缺失被挂起，禁止在缺少单位时猜测换算，补充后再生成。";
    }
    if (item.stage === "material_missing" || item.stage_label === "材质缺失") {
      return "因材质字段缺失被挂起，禁止编造材质属性，补充确认后再生成。";
    }
    if (item.stage === "pricing" || item.stage_label === "定价超价带") {
      return "因定价超出竞品价格带被挂起，待人工选定调价/换规格/放弃方案后再生成。";
    }
    return "该款处于待人工审批状态，审批通过后系统将继续生成完整 SKU 与上架文案。";
  }
  return "当前演示数据未返回该项明细，请核对原始商品包记录。";
}

function buildSteps(item: ProductItem, isPublished: boolean): Array<{ name: string; status: StepStatus; note: string }> {
  const pkg = item.package;
  const hasSku = Boolean(pkg?.skus && pkg.skus.length > 0);
  const hasCopy = Boolean(pkg?.title || (pkg?.bullets && pkg.bullets.length > 0));
  const blockedAtCompliance = item.decision === "block" && (
    item.stage === "vision" || item.stage === "compliance" || item.stage === "text" ||
    item.stage === "ocr" || item.stage === "authorization" || item.stage === "injection" ||
    item.stage_label.includes("合规") || item.stage_label.includes("授权") || item.stage_label.includes("注入")
  );
  const holdAtSeason = item.decision === "hold" && (item.stage === "season_window" || item.stage_label === "季节窗口");
  const holdAtAttr = item.decision === "hold" && (
    item.stage === "size_unit" || item.stage === "material_missing" ||
    item.stage_label === "尺寸单位" || item.stage_label === "材质缺失"
  );
  const holdAtPricing = item.decision === "hold" && (item.stage === "pricing" || item.stage_label === "定价超价带");
  const isIntakeHold = item.decision === "hold" && item.stage === "intake";

  if (item.decision === "pass") {
    return [
      { name: "选品", status: "done", note: "已完成" },
      { name: "合规", status: "done", note: "已通过" },
      { name: "类目", status: "done", note: pkg?.category_path?.join(" / ") || "已归类" },
      { name: "SKU", status: hasSku ? "done" : "pending", note: hasSku ? `${pkg!.skus!.length} 条` : "待补全" },
      { name: "定价", status: "done", note: "已核定" },
      { name: "文案", status: hasCopy ? "done" : "pending", note: hasCopy ? "已生成" : "待补全" },
      { name: "审批", status: "done", note: "已通过" },
      { name: "待上架", status: "done", note: isPublished ? "已上架" : "待上架" },
    ];
  }

  if (item.decision === "block") {
    const blockedLate = !blockedAtCompliance;
    return [
      { name: "选品", status: "done", note: "已完成" },
      { name: "合规", status: blockedAtCompliance ? "blocked" : "done", note: blockedAtCompliance ? `拦截：${item.stage_label}` : "已通过" },
      { name: "类目", status: blockedLate ? "done" : "pending", note: blockedLate ? "已识别" : "未执行" },
      { name: "SKU", status: "pending", note: "未生成" },
      { name: "定价", status: "pending", note: "未执行" },
      { name: "文案", status: "pending", note: "未生成" },
      { name: "审批", status: blockedLate ? "blocked" : "pending", note: blockedLate ? "已驳回" : "无需审批" },
      { name: "待上架", status: "pending", note: "已终止" },
    ];
  }

  if (item.in_season_pool) {
    const prepLabel = item.season_assessment?.prepWindowLabel || "备货窗口";
    return [
      { name: "选品", status: "done", note: "已完成" },
      { name: "合规", status: "current", note: `暂缓至 ${prepLabel}` },
      { name: "类目", status: "pending", note: "待窗口启动" },
      { name: "SKU", status: "pending", note: "待窗口启动" },
      { name: "定价", status: "pending", note: "待窗口启动" },
      { name: "文案", status: "pending", note: "待窗口启动" },
      { name: "审批", status: "pending", note: "未入人工队列" },
      { name: "待上架", status: "pending", note: "季节待上架池" },
    ];
  }

  // hold
  return [
    { name: "选品", status: "done", note: "已完成" },
    { name: "合规", status: holdAtSeason ? "current" : "done", note: holdAtSeason ? "窗口待确认" : "未触发拦截" },
    { name: "类目", status: holdAtAttr ? "current" : holdAtSeason ? "pending" : "done", note: holdAtAttr ? item.stage_label : holdAtSeason ? "待确认" : "已完成" },
    { name: "SKU", status: holdAtAttr || holdAtSeason ? "pending" : hasSku ? "done" : isIntakeHold ? "pending" : "done", note: hasSku ? `${pkg!.skus!.length} 条` : "待生成" },
    { name: "定价", status: holdAtPricing ? "current" : holdAtAttr || holdAtSeason ? "pending" : "done", note: holdAtPricing ? "超价带待裁定" : holdAtAttr || holdAtSeason ? "待前置完成" : "已核定" },
    { name: "文案", status: hasCopy ? "done" : "pending", note: hasCopy ? "已生成" : "待审批后生成" },
    { name: "审批", status: isIntakeHold ? "current" : "current", note: "当前停留" },
    { name: "待上架", status: "pending", note: "未开始" },
  ];
}

function getAgentSuggestion(item: ProductItem): string {
  if (item.season_assessment) {
    return item.season_assessment.suggestion;
  }
  if (item.decision === "block") {
    return "高风险拦截项不允许直接放行；建议替换风险图案/元素或核实官方授权证明后重新提审。";
  }
  if (item.stage === "season_window" || item.stage_label === "季节窗口") {
    return "当前处于目标节日临近窗口，请人工确认是否小批量快速上架或延至下季备货窗口。";
  }
  if (item.stage === "size_unit" || item.stage_label === "尺寸单位") {
    return "建议退回补充明确尺寸单位（如 cm / inch），确认无误后再生成 SKU 与上架文案。";
  }
  if (item.stage === "material_missing" || item.stage_label === "材质缺失") {
    return "建议向供应商核实真实材质并回填属性字段，避免后续文案编造引发售后纠纷。";
  }
  if (item.stage === "pricing" || item.stage_label === "定价超价带") {
    return "建议从三方案中选择：① 合理提价并补充卖点；② 调整为低成本规格；③ 放弃该款。";
  }
  if (item.decision === "hold") {
    return "请核对图片、价格、目标店铺与属性字段；确认合规且信息完整后可点击底部「通过」。";
  }
  return "合规与属性检查已通过，当前处于待上架队列，可前往商品库或任务中心确认上架。";
}

function statusBadgeMeta(item: ProductItem, isPublished: boolean, publishedCount: number) {
  if (item.in_season_pool) {
    return { text: "季节待上架", cls: "b" };
  }
  if (item.decision === "pass") {
    if (isPublished) return { text: `已通过 / 已上架 ${publishedCount}/6 店`, cls: "g" };
    return { text: "已通过 / 待上架", cls: "g" };
  }
  if (item.decision === "block") {
    return { text: "已拦截 / 已驳回", cls: "r" };
  }
  return { text: "待审批", cls: "a" };
}

function riskBadgeText(item: ProductItem): { text: string; cls: string } {
  const r = (item.risk_level || "").toLowerCase();
  if (r === "high") return { text: "高风险", cls: "r" };
  if (r === "medium") return { text: "中风险", cls: "a" };
  return { text: "低风险", cls: "g" };
}

export function ProductDetailDrawer({
  item,
  intakeTask,
  approvalRecord,
  citations = [],
  assignments = [],
  publishEntries = {},
  sheinMappings = {},
  sheinProfiles = {},
  onSheinPublish,
  onSheinResolveConfirm,
  onSheinFixRejected,
  onSheinReplayWebhook,
  onClose,
  onApprove,
  onPromoteSeasonItem,
  queueInfo,
  extraFooter,
  zIndex,
}: Props) {
  const [imgError, setImgError] = useState(false);
  const [confirmOffSeason, setConfirmOffSeason] = useState(false);
  const [simStore, setSimStore] = useState<string>(ALL_STORES[0]);
  const [simScenario, setSimScenario] = useState<SheinScenario>("normal");

  useEffect(() => {
    setImgError(false);
  }, [item.id, item.image_file, item.image_url]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const publishedStores = ALL_STORES.filter(
    (s) => publishEntries[`${item.id}__${s}`]?.status === "published"
  );
  const isPublished = publishedStores.length > 0;
  const statusMeta = statusBadgeMeta(item, isPublished, publishedStores.length);
  const riskMeta = riskBadgeText(item);

  const pkg = item.package;
  const displayTitle = pkg?.title || intakeTask?.title || `${item.theme || "通用"} · ${item.style || item.id}`;
  const assignedStores = assignments
    .filter((a) => String(a["商品编号"]) === item.id)
    .map((a) => String(a["店铺"]));
  const targetStores =
    intakeTask?.stores?.length
      ? intakeTask.stores
      : assignedStores.length
      ? Array.from(new Set(assignedStores))
      : [];

  // Pricing info
  const costYuan = typeof item.cost_cents === "number" && item.cost_cents > 0 ? item.cost_cents / 100 : null;
  const suggestedPriceYuan = costYuan !== null ? Number((costYuan * 2.2).toFixed(2)) : null;
  const displayPriceYuan =
    intakeTask?.price_yuan && intakeTask.price_yuan > 0
      ? intakeTask.price_yuan
      : pkg?.activity_price !== undefined && pkg?.activity_price !== ""
      ? Number(pkg.activity_price)
      : suggestedPriceYuan;
  const isPricingIssue =
    item.stage === "pricing" || item.stage_label === "定价超价带" || (item.reason || "").includes("价格带");
  const isPlaceholderPrice = Boolean(pkg?.activity_price_is_placeholder) && !intakeTask?.price_yuan;

  // Attributes
  const attrs = pkg?.category_attributes || {};
  const sizeValue = String(attrs.size ?? item.size ?? "").trim();
  const sizeStatus = isMissingVal(sizeValue)
    ? "缺失"
    : !hasSizeUnit(sizeValue)
    ? `${sizeValue}（单位缺失）`
    : sizeValue;
  const materialValue = String(attrs.material ?? item.material ?? "").trim();
  const colorValue = attrs.color ?? attrs["颜色"];
  const sceneValue = attrs.scene ?? attrs["场景"];
  const usageValue = attrs.usage ?? attrs["用途"];
  const categoryPath = pkg?.category_path?.length ? pkg.category_path.join(" / ") : "背景布（默认类目）";

  // Compliance citations matching this SKU
  const matchedCitations = citations.filter((c) => String(c.编号) === item.id);
  const steps = buildSteps(item, isPublished);
  const currentStep = steps.find((s) => s.status === "current" || s.status === "blocked");
  const notGenReason = inferNotGeneratedReason(item);

  // Operation logs
  const opLogs: Array<{ time: string; action: string; detail: string; tone: string }> = [
    {
      time: intakeTask?.created_at || item.run_date || "演示基线",
      action: intakeTask ? `来源：${intakeTask.source}` : "来源：评测集基线",
      detail: intakeTask ? `确认候选进入审批中心（目标店铺：${targetStores.join("、") || "未指定"}）` : `批次运行进入流程（检查层：${item.stage_label}）`,
      tone: "purple",
    },
    {
      time: intakeTask?.created_at || item.run_date || "演示基线",
      action: item.decision === "block" ? "自动拦截" : item.decision === "hold" ? "进入待人工审批" : "检查通过",
      detail: item.reason || "通过规则与视觉预检",
      tone: item.decision === "block" ? "gray" : item.decision === "hold" ? "yellow" : "green",
    },
  ];
  if (approvalRecord) {
    opLogs.push({
      time: approvalRecord.decided_at,
      action: `人工审批：${approvalRecord.result}`,
      detail: `${approvalRecord.approver}${approvalRecord.reason ? ` · ${approvalRecord.reason}` : ""}`,
      tone: approvalRecord.result === "通过" ? "green" : "gray",
    });
  }

  const imageSrc = item.image_url || (item.image_file ? `/demo_images/${item.image_file}` : "");

  return createPortal(
    <div
      className="drawer-scrim"
      style={zIndex ? { zIndex } : undefined}
      onClick={onClose}
      role="presentation"
    >
      <aside
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${item.id} 商品详情`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="drawer-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="pill-row" style={{ gap: 6, marginBottom: 4 }}>
              <span className="badge n" style={{ fontFamily: "var(--num)" }}>{item.id}</span>
              <span className={`badge ${statusMeta.cls}`}>{statusMeta.text}</span>
              <span className={`badge ${riskMeta.cls}`}>{riskMeta.text}</span>
              {queueInfo && item.decision === "hold" && (
                <span className="badge b">待审 {queueInfo.index + 1}/{queueInfo.total}</span>
              )}
            </div>
            <h2 className="drawer-title">{displayTitle}</h2>
          </div>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="关闭详情" style={{ flex: "0 0 auto", padding: "8px 12px" }}>
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="drawer-body">
          {/* 1. 大图 + 基础信息 */}
          <section className="detail-section">
            <div className="drawer-img-wrap">
              {imageSrc && !imgError ? (
                <img
                  src={imageSrc}
                  alt={displayTitle}
                  onError={() => setImgError(true)}
                />
              ) : (
                <UnifiedImagePlaceholder />
              )}
            </div>
            <div className="kv-grid" style={{ marginTop: 12 }}>
              <div className="kv-item">
                <span className="kv-k">商品编号</span>
                <b className="kv-v" style={{ fontFamily: "var(--num)" }}>{item.id}</b>
              </div>
              <div className="kv-item">
                <span className="kv-k">主题</span>
                <b className="kv-v">{isMissingVal(item.theme) ? <em className="missing-tag">缺失</em> : item.theme}</b>
              </div>
              <div className="kv-item">
                <span className="kv-k">当前状态</span>
                <b className="kv-v">{statusMeta.text}</b>
              </div>
              <div className="kv-item">
                <span className="kv-k">风险等级</span>
                <b className="kv-v">{riskMeta.text}</b>
              </div>
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">目标店铺</span>
                <b className="kv-v">
                  {targetStores.length > 0 ? targetStores.join("、") : "未指定店铺（待上架前在确认上架时选择）"}
                </b>
              </div>
            </div>
          </section>

          {/* 2. 季节窗口判断（如有） */}
          {item.season_assessment && (
            <section className="detail-section">
              <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                <h3 className="sec-title" style={{ margin: 0 }}>季节窗口判断</h3>
                <span className={`badge ${item.season_assessment.tier === "too_far" ? "b" : item.season_assessment.tier === "too_close" ? "a" : "g"}`}>
                  {item.season_assessment.tier === "too_far"
                    ? "距节日过远 · 暂缓"
                    : item.season_assessment.tier === "too_close"
                    ? "临近截止 · 需人工决策"
                    : "备货窗口内"}
                </span>
              </div>
              <div className="kv-grid">
                <div className="kv-item">
                  <span className="kv-k">目标节日</span>
                  <b className="kv-v">{item.season_assessment.festival}（{item.season_assessment.month}月{item.season_assessment.day}日）</b>
                </div>
                <div className="kv-item">
                  <span className="kv-k">距离目标节日</span>
                  <b className="kv-v" style={{ fontFamily: "var(--num)" }}>{item.season_assessment.daysUntil} 天（按今日动态计算）</b>
                </div>
                <div className="kv-item">
                  <span className="kv-k">建议启动时间</span>
                  <b className="kv-v">{item.season_assessment.prepWindowLabel}</b>
                </div>
                <div className="kv-item">
                  <span className="kv-k">当前归属</span>
                  <b className="kv-v">{item.in_season_pool ? "季节待上架池" : item.decision === "hold" ? "人工审批" : statusMeta.text}</b>
                </div>
                <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                  <span className="kv-k">暂缓 / 窗口说明</span>
                  <span className="kv-v">{item.season_assessment.detailText}</span>
                </div>
              </div>
            </section>
          )}

          {/* 3. 流程进度 */}
          <section className="detail-section">
            <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <h3 className="sec-title">流程进度</h3>
              <span className={`badge ${item.decision === "pass" ? "g" : item.decision === "block" ? "r" : "a"}`}>
                {currentStep ? `当前停在：${currentStep.name}（${currentStep.note}）` : "已完成全部前置步骤"}
              </span>
            </div>
            <div className="step-track-8">
              {steps.map((s, idx) => (
                <div key={s.name} className={`st8-item ${s.status}`}>
                  <div className="st8-dot">
                    {s.status === "done" ? "✓" : s.status === "blocked" ? "!" : idx + 1}
                  </div>
                  <div className="st8-name">{s.name}</div>
                  <div className="st8-note">{s.note}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. 价格与判断依据 */}
          <section className="detail-section">
            <h3 className="sec-title">售价与价格带依据</h3>
            <div className="kv-grid">
              <div className="kv-item">
                <span className="kv-k">售价</span>
                <b className="kv-v" style={{ fontFamily: "var(--num)", color: "var(--blue)" }}>
                  {displayPriceYuan !== null ? `¥${displayPriceYuan.toFixed(2)}` : <em className="missing-tag">缺失</em>}
                  {isPlaceholderPrice && <span className="badge n" style={{ marginLeft: 6, fontSize: 10.5, padding: "1px 6px" }}>参考价</span>}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">成本</span>
                <b className="kv-v" style={{ fontFamily: "var(--num)" }}>
                  {costYuan !== null ? `¥${costYuan.toFixed(2)}` : <em className="missing-tag">缺失</em>}
                </b>
              </div>
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">价格带判断依据</span>
                <span className="kv-v">
                  {suggestedPriceYuan !== null
                    ? `按成本 × 2.2 推导建议售价 ¥${suggestedPriceYuan.toFixed(2)}（允许波动 ±15%：¥${(suggestedPriceYuan * 0.85).toFixed(2)}–¥${(suggestedPriceYuan * 1.15).toFixed(2)}）。`
                    : "缺少成本字段，暂无法自动计算建议价格带。"}
                  {isPlaceholderPrice && pkg?.activity_price_note ? ` 注：${pkg.activity_price_note}` : ""}
                </span>
              </div>
            </div>
            {isPricingIssue && (
              <div className="alert-box warn" style={{ marginTop: 10 }}>
                <b>定价异常原因：</b>{item.reason || "成本或建议售价超出当前类目竞品价格带。"}
                <div style={{ marginTop: 4 }}>
                  <b>处理建议：</b>① 提价并补充差异化卖点；② 更换低成本规格/面料；③ 若毛利不足建议放弃本款。
                </div>
              </div>
            )}
          </section>

          {/* 4. 类目与属性 */}
          <section className="detail-section">
            <h3 className="sec-title">类目与属性</h3>
            <div className="kv-grid">
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">类目路径</span>
                <b className="kv-v">{categoryPath}</b>
              </div>
              <div className="kv-item">
                <span className="kv-k">材质</span>
                <b className="kv-v">
                  {isMissingVal(materialValue) ? <em className="missing-tag">缺失</em> : materialValue}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">尺寸及单位</span>
                <b className="kv-v">
                  {isMissingVal(sizeValue) ? (
                    <em className="missing-tag">缺失</em>
                  ) : !hasSizeUnit(sizeValue) ? (
                    <em className="missing-tag">{sizeStatus}</em>
                  ) : (
                    sizeValue
                  )}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">颜色</span>
                <b className="kv-v">
                  {isMissingVal(colorValue) ? <em className="missing-tag">缺失</em> : String(colorValue)}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">场景</span>
                <b className="kv-v">
                  {isMissingVal(sceneValue) ? <em className="missing-tag">缺失</em> : String(sceneValue)}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">用途</span>
                <b className="kv-v">
                  {isMissingVal(usageValue) ? <em className="missing-tag">缺失</em> : String(usageValue)}
                </b>
              </div>
              <div className="kv-item">
                <span className="kv-k">款式风格</span>
                <b className="kv-v">
                  {isMissingVal(item.style) ? <em className="missing-tag">缺失</em> : item.style}
                </b>
              </div>
            </div>
          </section>

          {/* 5. SKU 矩阵 */}
          <section className="detail-section">
            <h3 className="sec-title">SKU 矩阵</h3>
            {pkg?.skus && pkg.skus.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU 编码</th>
                      <th>尺寸</th>
                      <th>颜色</th>
                      <th>材质</th>
                      <th>价格</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pkg.skus.map((sku, idx) => (
                      <tr key={sku.code || idx}>
                        <td style={{ fontFamily: "var(--num)", fontWeight: 700 }}>{sku.code || `${item.id}-SKU-${idx + 1}`}</td>
                        <td>{isMissingVal(sku.size) ? <em className="missing-tag">缺失</em> : sku.size}</td>
                        <td>{isMissingVal(sku.color) ? <em className="missing-tag">缺失</em> : sku.color}</td>
                        <td>{isMissingVal(sku.material) ? <em className="missing-tag">缺失</em> : sku.material}</td>
                        <td style={{ fontFamily: "var(--num)" }}>
                          {sku.price_yuan ? `¥${sku.price_yuan.toFixed(2)}` : displayPriceYuan !== null ? `¥${displayPriceYuan.toFixed(2)}` : <em className="missing-tag">缺失</em>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="alert-box muted">
                <b>尚未生成 SKU：</b>{notGenReason}
              </div>
            )}
          </section>

          {/* 6. 标题与卖点文案 */}
          <section className="detail-section">
            <h3 className="sec-title">标题与卖点文案</h3>
            {pkg?.title || (pkg?.bullets && pkg.bullets.length > 0) ? (
              <div style={{ display: "grid", gap: 8 }}>
                <div>
                  <span className="kv-k">生成标题</span>
                  <div style={{ fontWeight: 800, marginTop: 3, lineHeight: 1.5 }}>{pkg?.title || "（暂无标题）"}</div>
                </div>
                {pkg?.bullets && pkg.bullets.length > 0 ? (
                  <div>
                    <span className="kv-k">卖点</span>
                    <ul className="bullet-list">
                      {pkg.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="alert-box muted">
                    <b>卖点尚未生成：</b>{notGenReason}
                  </div>
                )}
              </div>
            ) : (
              <div className="alert-box muted">
                <b>尚未生成标题与卖点：</b>{notGenReason}
              </div>
            )}
          </section>

          {/* 7. 合规结果 */}
          <section className="detail-section">
            <h3 className="sec-title">合规结果</h3>
            <div className="kv-grid">
              <div className="kv-item">
                <span className="kv-k">检查层</span>
                <b className="kv-v">{item.stage_label || item.stage}</b>
              </div>
              <div className="kv-item">
                <span className="kv-k">判定结果</span>
                <b className="kv-v">{statusMeta.text}</b>
              </div>
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">拦截 / 挂起原因</span>
                <div className="kv-v">{item.reason || "通过视觉预检与全部确定性闸门检查。"}</div>
              </div>
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">命中规则 / 判例</span>
                <div className="kv-v">
                  {matchedCitations.length > 0 ? (
                    <ul className="bullet-list">
                      {matchedCitations.map((c, i) => (
                        <li key={i}>
                          <b>[{c.检查层}]</b> {c.理由与判例}
                        </li>
                      ))}
                    </ul>
                  ) : item.decision === "pass" ? (
                    "未命中拦截或挂起规则"
                  ) : (
                    `规则层「${item.stage_label}」触发处置（${item.risk_level === "high" ? "高风险强制拦截" : "中风险人工复核"}）`
                  )}
                </div>
              </div>
              <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                <span className="kv-k">Agent 建议</span>
                <div className="kv-v" style={{ color: item.decision === "block" ? "var(--red)" : "var(--ink)" }}>
                  {getAgentSuggestion(item)}
                </div>
              </div>
            </div>
          </section>

          {/* 8. 平台发布（SHEIN 适配层 · 演示模拟） */}
          <section className="detail-section">
            <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <h3 className="sec-title" style={{ margin: 0 }}>平台发布</h3>
              <span className="badge n">演示适配层 · 非真实 SHEIN 回执</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--sub)", marginBottom: 10, lineHeight: 1.5 }}>
              注：<b>人工审批通过</b>仅表示进入待上架，不等于<b>平台审核通过</b>。同一商品在不同店铺独立维护发布映射与幂等键。
            </div>

            {onSheinPublish && item.decision === "pass" && (
              <div className="pill-row" style={{ gap: 8, marginBottom: 10 }}>
                <select
                  className="set-select"
                  value={simStore}
                  onChange={(e) => setSimStore(e.target.value)}
                  aria-label="选择发布店铺"
                >
                  {ALL_STORES.map((s) => (
                    <option key={s} value={s}>
                      {s}（{sheinProfiles[s]?.site || "SHEIN"}）
                    </option>
                  ))}
                </select>
                <select
                  className="set-select"
                  value={simScenario}
                  onChange={(e) => setSimScenario(e.target.value as SheinScenario)}
                  aria-label="选择模拟场景"
                >
                  <option value="normal">正常发布</option>
                  <option value="reject_attr">模拟审核驳回</option>
                  <option value="quota_exceeded">模拟额度不足</option>
                  <option value="auth_expired">模拟授权过期</option>
                  <option value="timeout_recover">模拟网络超时</option>
                </select>
                <button
                  type="button"
                  className="btn primary"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() => onSheinPublish(item, simStore, simScenario)}
                >
                  确认上架（模拟）
                </button>
              </div>
            )}

            {(() => {
              const related = Object.values(sheinMappings).filter(
                (m) => m.localProductId === item.id
              );
              if (related.length === 0) {
                return (
                  <div className="alert-box muted">
                    暂未生成平台发布映射。{item.decision === "pass" ? "可选择目标店铺和演示场景点击「确认上架（模拟）」。" : "需先通过合规与人工审批后才可发起发布。"}
                  </div>
                );
              }
              return (
                <div style={{ display: "grid", gap: 10 }}>
                  {related.map((m) => {
                    const badgeCls =
                      m.publishStatus === "published"
                        ? "g"
                        : m.publishStatus === "rejected" || m.publishStatus === "failed"
                        ? "r"
                        : m.publishStatus === "confirming" || m.publishStatus === "auditing"
                        ? "a"
                        : "b";
                    const steps: Array<{ label: string; state: "done" | "cur" | "err" | "wait" }> = [
                      {
                        label: "校验",
                        state: m.validationIssues.length > 0 ? "err" : "done",
                      },
                      {
                        label: "图片上传",
                        state: m.failedStep === "upload_image" ? "err" : m.stepLogs.some((l) => l.step === "upload_image" && l.status === "ok") ? "done" : m.publishStatus === "uploading_image" ? "cur" : "wait",
                      },
                      {
                        label: "商品提交",
                        state: m.failedStep === "submit" ? "err" : m.publishStatus === "confirming" ? "cur" : m.spuId ? "done" : m.publishStatus === "submitting" ? "cur" : "wait",
                      },
                      {
                        label: "平台审核",
                        state: m.publishStatus === "rejected" ? "err" : m.publishStatus === "published" ? "done" : m.publishStatus === "auditing" ? "cur" : "wait",
                      },
                      {
                        label: "已上架",
                        state: m.publishStatus === "published" ? "done" : "wait",
                      },
                    ];
                    return (
                      <div key={m.idempotencyKey} style={{ padding: 10, borderRadius: 12, border: "1px solid var(--line-soft)", background: "rgba(255,255,255,0.9)" }}>
                        <div className="pill-row" style={{ justifyContent: "space-between", gap: 6, marginBottom: 6 }}>
                          <b style={{ fontSize: 13 }}>{m.storeId} · {m.site}（{m.currency}）</b>
                          <span className={`badge ${badgeCls}`}>{SHEIN_STATUS_LABEL[m.publishStatus]}</span>
                        </div>
                        <div className="kv-grid" style={{ fontSize: 12 }}>
                          <div className="kv-item"><span className="kv-k">平台 SPU</span><span className="kv-v">{m.spuId || "未生成"}</span></div>
                          <div className="kv-item"><span className="kv-k">提交 / 审核时间</span><span className="kv-v">{m.submittedAt || "—"} / {m.auditUpdatedAt || "—"}</span></div>
                          <div className="kv-item" style={{ gridColumn: "1 / -1" }}><span className="kv-k">幂等键 / 最近请求</span><span className="kv-v" style={{ fontFamily: "ui-monospace, monospace", fontSize: 11 }}>{m.idempotencyKey} · {m.requestId || "—"}</span></div>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4, marginTop: 8 }}>
                          {steps.map((st) => (
                            <div
                              key={st.label}
                              style={{
                                textAlign: "center",
                                fontSize: 10.5,
                                fontWeight: 700,
                                padding: "4px 2px",
                                borderRadius: 8,
                                background: st.state === "done" ? "var(--green-bg)" : st.state === "err" ? "var(--red-bg)" : st.state === "cur" ? "var(--amber-bg)" : "rgba(90,100,160,0.06)",
                                color: st.state === "done" ? "var(--green)" : st.state === "err" ? "var(--red)" : st.state === "cur" ? "var(--amber)" : "var(--sub)",
                              }}
                            >
                              {st.label}
                            </div>
                          ))}
                        </div>
                        {m.validationIssues.length > 0 && (
                          <div className="alert-box warn" style={{ marginTop: 8 }}>
                            {m.validationIssues.map((vi) => (
                              <div key={vi.code}>• <b>{vi.field}</b>：{vi.message}（{vi.fixHint}）</div>
                            ))}
                          </div>
                        )}
                        {m.publishStatus === "rejected" && (
                          <div className="alert-box warn" style={{ marginTop: 8, background: "var(--red-bg)", color: "var(--red)", borderColor: "rgba(224,58,47,0.35)" }}>
                            <div><b>驳回分类：</b>{m.rejectCategory} · <b>问题字段：</b>{m.rejectField}</div>
                            <div>{m.errorMessage}</div>
                          </div>
                        )}
                        {m.publishStatus === "confirming" && (
                          <div className="alert-box warn" style={{ marginTop: 8 }}>
                            {m.errorMessage}
                          </div>
                        )}
                        <div className="pill-row" style={{ marginTop: 8, justifyContent: "flex-end", gap: 6 }}>
                          {m.publishStatus === "rejected" && onSheinFixRejected && (
                            <button type="button" className="btn primary" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => onSheinFixRejected(item.id, m.storeId)}>
                              去修复
                            </button>
                          )}
                          {m.publishStatus === "confirming" && onSheinResolveConfirm && (
                            <button type="button" className="btn primary" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => onSheinResolveConfirm(item.id, m.storeId)}>
                              查询平台状态
                            </button>
                          )}
                          {m.publishStatus === "failed" && onSheinPublish && (
                            <button type="button" className="btn primary" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => onSheinPublish(item, m.storeId, "normal")}>
                              重试当前步骤（已重试 {m.retryCount} 次）
                            </button>
                          )}
                          {m.spuId && onSheinReplayWebhook && (
                            <button type="button" className="btn ghost" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => onSheinReplayWebhook(item.id, m.storeId)}>
                              重放 Webhook（幂等测试）
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>

          {/* 9. 操作记录 */}
          <section className="detail-section">
            <h3 className="sec-title">操作记录</h3>
            <div>
              {opLogs.map((log, i) => (
                <div key={i} className="tl-row">
                  <span className={`tl-dot ${log.tone}`} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="pill-row" style={{ justifyContent: "space-between", gap: 6 }}>
                      <b style={{ fontSize: 13 }}>{log.action}</b>
                      <span style={{ fontSize: 12, color: "var(--faint)", fontFamily: "var(--num)" }}>{log.time}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--sub)", marginTop: 2 }}>{log.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Sticky Footer */}
        <div className="drawer-foot">
          {item.in_season_pool ? (
            <>
              <span style={{ fontSize: 12.5, color: "var(--sub)", marginRight: "auto" }}>
                已暂缓至 {item.season_assessment?.prepWindowLabel || "备货窗口"}再评估，不占用人工审批队列
              </span>
              {onPromoteSeasonItem && (
                <button type="button" className="btn ghost" onClick={() => setConfirmOffSeason(true)}>
                  反季小批量上架
                </button>
              )}
              <button type="button" className="btn primary" onClick={onClose}>
                知道了
              </button>
            </>
          ) : item.decision === "hold" && onApprove ? (
            <>
              <span style={{ fontSize: 12.5, color: "var(--sub)", marginRight: "auto" }}>
                审批后将自动切换至下一款待审批商品
              </span>
              <button type="button" className="btn ghost" onClick={() => onApprove(item.id, "驳回")}>
                驳回
              </button>
              <button type="button" className="btn primary" onClick={() => onApprove(item.id, "通过")}>
                通过
              </button>
              {extraFooter}
            </>
          ) : (
            <>
              <span className={`badge ${item.decision === "pass" ? "g" : "r"}`} style={{ marginRight: "auto" }}>
                只读模式：{item.decision === "pass" ? "已通过/待上架，不可重复审批" : "已拦截/已驳回，不可重复审批"}
              </span>
              {item.decision === "pass" && (
                <>
                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: "8px 12px", fontSize: 12.5 }}
                    onClick={() => exportProductsAsCsv([item], publishEntries, `${item.id}_package.csv`)}
                  >
                    导出 CSV
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: "8px 12px", fontSize: 12.5 }}
                    onClick={() => exportProductsAsJson([item], publishEntries, `${item.id}_package.json`)}
                  >
                    导出 JSON
                  </button>
                </>
              )}
              {extraFooter}
              <button type="button" className="btn ghost" onClick={onClose}>
                关闭
              </button>
            </>
          )}
        </div>
      </aside>
      {confirmOffSeason && (
        <div className="drawer-scrim" style={{ zIndex: (zIndex ?? 120) + 20 }} onClick={() => setConfirmOffSeason(false)}>
          <div
            className="modal"
            style={{ width: "min(440px, 92vw)" }}
            role="dialog"
            aria-modal="true"
            aria-label="确认反季小批量上架"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>确认反季小批量上架</h2>
            <p style={{ margin: 0, color: "var(--ink)", lineHeight: 1.65, fontSize: 14 }}>
              当前为反季商品，确认仍要小批量上架吗？
            </p>
            <p style={{ margin: "8px 0 0", color: "var(--sub)", lineHeight: 1.55, fontSize: 12.5 }}>
              确认后，该商品将从「季节待上架池」转入「人工审批」队列，等待进一步审批。
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
              <button type="button" className="btn ghost" onClick={() => setConfirmOffSeason(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setConfirmOffSeason(false);
                  onPromoteSeasonItem?.(item.id);
                }}
              >
                确认转入人工审批
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
