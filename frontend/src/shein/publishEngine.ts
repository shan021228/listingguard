import type { ProductItem } from "../types";
import type {
  SheinPlatformMapping,
  SheinPublishStatus,
  SheinScenario,
  SheinStoreProfile,
  SheinValidationIssue,
  SheinWebhookEvent,
} from "./types";
import { MockSheinProvider } from "./mockProvider";

export const sharedMockSheinProvider = new MockSheinProvider();

export const SHEIN_STATUS_LABEL: Record<SheinPublishStatus, string> = {
  unpublished: "未发布",
  validating: "校验中",
  uploading_image: "图片上传中",
  submitting: "提交中",
  confirming: "结果确认中",
  auditing: "平台审核中",
  published: "已上架",
  rejected: "已驳回待修复",
  failed: "发布失败",
  delisted: "已下架",
};

export const SHEIN_AUTH_LABEL = {
  unauthorized: { text: "未授权", cls: "n" },
  authorized: { text: "已授权", cls: "g" },
  expiring: { text: "即将过期", cls: "a" },
  expired: { text: "已过期", cls: "r" },
} as const;

export function buildIdempotencyKey(productId: string, storeId: string, pkgVersion = "v1"): string {
  return `idem:${productId}:${storeId}:${pkgVersion}`;
}

export function mappingKey(productId: string, storeId: string): string {
  return `${productId}__${storeId}`;
}

function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

export function runPrePublishValidation(
  item: ProductItem,
  profile: SheinStoreProfile,
  scenario: SheinScenario = "normal"
): SheinValidationIssue[] {
  const issues: SheinValidationIssue[] = [];

  if (scenario === "auth_expired" || profile.authStatus === "expired" || profile.authStatus === "unauthorized") {
    issues.push({
      code: "AUTH_INVALID",
      field: "店铺授权",
      message: profile.authStatus === "unauthorized" ? "店铺尚未完成授权" : "店铺授权已过期",
      fixHint: "前往「店铺管理」重新完成官方授权",
    });
  }

  if (scenario === "quota_exceeded" || profile.remainingQuota <= 0) {
    issues.push({
      code: "QUOTA_EXCEEDED",
      field: "今日发布额度",
      message: `今日剩余额度不足（${profile.remainingQuota}/${profile.dailyQuota}）`,
      fixHint: "切换其他有额度的店铺，或等待次日额度重置",
    });
  }

  if (profile.templateExpired || profile.categoryVersion === "未同步") {
    issues.push({
      code: "TEMPLATE_EXPIRED",
      field: "类目与属性模板",
      message: "类目树或属性模板版本已过期/未同步",
      fixHint: "前往「店铺管理」同步最新类目与属性模板",
    });
  }

  if (!item.image_file && !item.image_url) {
    issues.push({
      code: "IMAGE_MISSING",
      field: "商品图片",
      message: "缺少主图，无法上传至平台",
      fixHint: "在商品详情补充合格商品主图",
    });
  }

  if (item.decision === "block") {
    issues.push({
      code: "COMPLIANCE_BLOCKED",
      field: "合规状态",
      message: "商品已被合规拦截，严禁发布",
      fixHint: "更换风险图案或核实官方授权后重新提审",
    });
  } else if (item.decision !== "pass" || item.in_season_pool) {
    issues.push({
      code: "MANUAL_APPROVAL_REQUIRED",
      field: "人工审批",
      message: "人工审批尚未通过，不能直接发布",
      fixHint: "先在「审批中心」完成人工审批通过",
    });
  }

  const pkg = item.package;
  if (!pkg?.title && !item.style) {
    issues.push({
      code: "TITLE_MISSING",
      field: "商品标题",
      message: "缺少商品标题",
      fixHint: "补充标题与卖点文案",
    });
  }
  if (!item.material || item.material.includes("缺失")) {
    issues.push({
      code: "MATERIAL_MISSING",
      field: "材质属性",
      message: "必填属性「材质」缺失",
      fixHint: "回填真实材质属性并重新校验",
    });
  }
  if (!item.size || item.size.includes("无单位")) {
    issues.push({
      code: "SIZE_UNIT_MISSING",
      field: "尺寸属性",
      message: "必填属性「尺寸及单位」不完整",
      fixHint: "补齐明确单位（如 cm / inch）",
    });
  }

  return issues;
}

export async function runSheinPublishSequence(params: {
  item: ProductItem;
  profile: SheinStoreProfile;
  existing?: SheinPlatformMapping | null;
  scenario: SheinScenario;
  onUpdate: (mapping: SheinPlatformMapping) => void;
}): Promise<SheinPlatformMapping> {
  const { item, profile, existing, scenario, onUpdate } = params;
  const idemKey = buildIdempotencyKey(item.id, profile.storeId, "v1");

  // Idempotency guard: do not create duplicate SPUs for active/published/rejected items
  if (
    existing &&
    existing.idempotencyKey === idemKey &&
    (existing.publishStatus === "published" ||
      existing.publishStatus === "auditing" ||
      existing.publishStatus === "validating" ||
      existing.publishStatus === "uploading_image" ||
      existing.publishStatus === "submitting" ||
      existing.publishStatus === "confirming")
  ) {
    const dupLog = {
      step: "validation" as const,
      status: "skipped" as const,
      time: nowTime(),
      requestId: existing.requestId,
      message: "命中幂等键，复用已有发布任务，未重复生成商品。",
    };
    const next = { ...existing, stepLogs: [...existing.stepLogs, dupLog] };
    onUpdate(next);
    return next;
  }

  // Rejected items MUST be repaired before re-listing
  if (existing && existing.publishStatus === "rejected") {
    return existing;
  }

  let mapping: SheinPlatformMapping = {
    localProductId: item.id,
    storeId: profile.storeId,
    site: profile.site,
    currency: profile.currency,
    spuId: existing?.spuId ?? null,
    skcId: existing?.skcId ?? null,
    skuIds: existing?.skuIds ?? [],
    publishStatus: "validating",
    idempotencyKey: idemKey,
    packageVersion: "v1",
    requestId: "",
    submittedAt: null,
    auditUpdatedAt: null,
    rejectCategory: null,
    rejectField: null,
    rawErrorCode: null,
    errorMessage: null,
    retryCount: existing?.retryCount ?? 0,
    nextRetryAt: null,
    finalFailureReason: null,
    failedStep: null,
    validationIssues: [],
    stepLogs: [],
    lastEventTimestamp: Date.now(),
    isDemoMock: true,
  };
  onUpdate({ ...mapping });

  // Step 1: Pre-publish validation
  const issues = runPrePublishValidation(item, profile, scenario);
  if (issues.length > 0) {
    mapping = {
      ...mapping,
      publishStatus: "unpublished",
      failedStep: "validation",
      rawErrorCode: issues[0].code,
      errorMessage: issues.map((i) => `${i.field}：${i.message}`).join("；"),
      validationIssues: issues,
      stepLogs: [
        ...mapping.stepLogs,
        {
          step: "validation",
          status: "failed",
          time: nowTime(),
          requestId: `VAL-${Date.now().toString(36).toUpperCase()}`,
          message: `发布前校验未通过（${issues.length} 项），已阻止提交，未生成平台商品。`,
        },
      ],
    };
    onUpdate({ ...mapping });
    return mapping;
  }
  mapping = {
    ...mapping,
    stepLogs: [
      ...mapping.stepLogs,
      { step: "validation", status: "ok", time: nowTime(), requestId: `VAL-${item.id}`, message: "发布前 6 项校验全部通过（演示模拟）" },
    ],
    publishStatus: "uploading_image",
  };
  onUpdate({ ...mapping });

  // Step 2: Upload image
  const imgRes = await sharedMockSheinProvider.uploadImage(profile.storeId, item.image_url || item.image_file, scenario);
  if (!imgRes.ok) {
    mapping = {
      ...mapping,
      publishStatus: "failed",
      failedStep: "upload_image",
      requestId: imgRes.requestId,
      rawErrorCode: imgRes.errorCode ?? "UPLOAD_FAILED",
      errorMessage: imgRes.message,
      retryCount: mapping.retryCount + 1,
      stepLogs: [
        ...mapping.stepLogs,
        { step: "upload_image", status: "failed", time: imgRes.timestamp, requestId: imgRes.requestId, message: imgRes.message },
      ],
    };
    onUpdate({ ...mapping });
    return mapping;
  }
  mapping = {
    ...mapping,
    requestId: imgRes.requestId,
    publishStatus: "submitting",
    stepLogs: [
      ...mapping.stepLogs,
      { step: "upload_image", status: "ok", time: imgRes.timestamp, requestId: imgRes.requestId, message: `图片已上传：${imgRes.data?.platformImageId}` },
    ],
  };
  onUpdate({ ...mapping });

  // Step 3: Publish product
  const pubRes = await sharedMockSheinProvider.publishProduct(
    profile.storeId,
    { id: item.id, title: item.package?.title || item.style },
    idemKey,
    scenario
  );
  if (!pubRes.ok) {
    if (pubRes.errorCode === "NETWORK_TIMEOUT") {
      mapping = {
        ...mapping,
        publishStatus: "confirming",
        failedStep: "confirm",
        requestId: pubRes.requestId,
        rawErrorCode: pubRes.errorCode,
        errorMessage: pubRes.message,
        stepLogs: [
          ...mapping.stepLogs,
          { step: "submit", status: "pending", time: pubRes.timestamp, requestId: pubRes.requestId, message: pubRes.message },
        ],
      };
      onUpdate({ ...mapping });
      return mapping;
    }
    mapping = {
      ...mapping,
      publishStatus: "failed",
      failedStep: "submit",
      requestId: pubRes.requestId,
      rawErrorCode: pubRes.errorCode ?? "SUBMIT_FAILED",
      errorMessage: pubRes.message,
      retryCount: mapping.retryCount + 1,
      stepLogs: [
        ...mapping.stepLogs,
        { step: "submit", status: "failed", time: pubRes.timestamp, requestId: pubRes.requestId, message: pubRes.message },
      ],
    };
    onUpdate({ ...mapping });
    return mapping;
  }

  mapping = {
    ...mapping,
    spuId: pubRes.data?.spuId ?? null,
    skcId: pubRes.data?.skcId ?? null,
    skuIds: pubRes.data?.skuIds ?? [],
    requestId: pubRes.requestId,
    submittedAt: pubRes.timestamp,
    publishStatus: "auditing",
    stepLogs: [
      ...mapping.stepLogs,
      { step: "submit", status: "ok", time: pubRes.timestamp, requestId: pubRes.requestId, message: `商品已提交：${pubRes.data?.spuId}` },
    ],
  };
  onUpdate({ ...mapping });

  // Step 4: Audit query
  const auditRes = await sharedMockSheinProvider.queryProductAuditStatus(
    profile.storeId,
    mapping.spuId ?? "",
    scenario
  );
  if (auditRes.ok && auditRes.data?.status === "rejected") {
    mapping = {
      ...mapping,
      publishStatus: "rejected",
      auditUpdatedAt: auditRes.timestamp,
      rejectCategory: auditRes.data.rejectCategory ?? "信息不合规",
      rejectField: auditRes.data.rejectField ?? "商品属性",
      rawErrorCode: auditRes.data.errorCode ?? "AUDIT_REJECTED",
      errorMessage: auditRes.data.message,
      requestId: auditRes.requestId,
      stepLogs: [
        ...mapping.stepLogs,
        { step: "audit", status: "rejected", time: auditRes.timestamp, requestId: auditRes.requestId, message: auditRes.data.message },
      ],
    };
    onUpdate({ ...mapping });
    return mapping;
  }

  mapping = {
    ...mapping,
    publishStatus: "published",
    auditUpdatedAt: auditRes.timestamp,
    requestId: auditRes.requestId,
    errorMessage: null,
    stepLogs: [
      ...mapping.stepLogs,
      { step: "audit", status: "ok", time: auditRes.timestamp, requestId: auditRes.requestId, message: auditRes.data?.message ?? "演示模拟：平台审核通过，已上架" },
    ],
  };
  onUpdate({ ...mapping });
  return mapping;
}

export async function resolveConfirmingMapping(
  mapping: SheinPlatformMapping
): Promise<SheinPlatformMapping> {
  const res = await sharedMockSheinProvider.queryProductAuditStatus(
    mapping.storeId,
    mapping.spuId ?? mapping.idempotencyKey,
    "normal"
  );
  return {
    ...mapping,
    spuId: mapping.spuId ?? `MOCK-SPU-${mapping.storeId.replace(/[^0-9A-Za-z]/g, "")}-${mapping.localProductId}`,
    skcId: mapping.skcId ?? `MOCK-SKC-${mapping.storeId.replace(/[^0-9A-Za-z]/g, "")}-${mapping.localProductId}-01`,
    skuIds: mapping.skuIds.length ? mapping.skuIds : [`MOCK-SKU-${mapping.storeId.replace(/[^0-9A-Za-z]/g, "")}-${mapping.localProductId}-01`],
    publishStatus: "published",
    failedStep: null,
    rawErrorCode: null,
    errorMessage: null,
    auditUpdatedAt: res.timestamp,
    requestId: res.requestId,
    stepLogs: [
      ...mapping.stepLogs,
      {
        step: "confirm",
        status: "ok",
        time: res.timestamp,
        requestId: res.requestId,
        message: "状态查询确认平台已接收并审核通过（未重复提交）。",
      },
    ],
  };
}

export function applyWebhookEvent(
  mapping: SheinPlatformMapping,
  event: SheinWebhookEvent,
  processedEventIds: Set<string>
): { outcome: "applied" | "ignored_duplicate" | "ignored_stale" | "rejected_signature"; mapping: SheinPlatformMapping } {
  if (!event.signature || !event.signature.startsWith("sig_demo_")) {
    return { outcome: "rejected_signature", mapping };
  }
  if (processedEventIds.has(event.eventId)) {
    return { outcome: "ignored_duplicate", mapping };
  }
  if (event.timestamp < mapping.lastEventTimestamp) {
    return { outcome: "ignored_stale", mapping };
  }
  processedEventIds.add(event.eventId);
  const nextStatus = event.status ?? mapping.publishStatus;
  return {
    outcome: "applied",
    mapping: {
      ...mapping,
      publishStatus: nextStatus,
      auditUpdatedAt: nowTime(),
      lastEventTimestamp: event.timestamp,
      rejectCategory: event.reasonCategory ?? mapping.rejectCategory,
      rejectField: event.reasonField ?? mapping.rejectField,
      rawErrorCode: event.errorCode ?? mapping.rawErrorCode,
      errorMessage: event.eventType === "product.audit_rejected" ? event.message : mapping.errorMessage,
      stepLogs: [
        ...mapping.stepLogs,
        {
          step: "webhook",
          status: nextStatus === "rejected" ? "rejected" : "ok",
          time: nowTime(),
          requestId: event.eventId,
          message: `Webhook 已处理（${event.eventType}）：${event.message}`,
        },
      ],
    },
  };
}
