import type {
  SheinApiResponse,
  SheinProvider,
  SheinPublishStatus,
  SheinScenario,
  SheinStoreProfile,
  SheinWebhookEvent,
} from "./types";

function makeReqId(prefix = "MOCK-REQ"): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

function delay(ms = 140): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const INITIAL_STORE_PROFILES: Record<string, SheinStoreProfile> = {
  店1: {
    storeId: "店1",
    adapterMode: "mock",
    authStatus: "authorized",
    authScope: ["product:write", "product:audit", "image:upload", "quota:read"],
    authExpiresAt: "2027-06-30",
    site: "SHEIN-US",
    currency: "USD",
    language: "en-US",
    dailyQuota: 20,
    remainingQuota: 11,
    categoryVersion: "v2026.12.1",
    categorySyncedAt: "2026-12-22 09:30",
    attrTemplateVersion: "tpl-v4.2",
    attrSyncedAt: "2026-12-22 09:30",
  },
  店2: {
    storeId: "店2",
    adapterMode: "mock",
    authStatus: "authorized",
    authScope: ["product:write", "product:audit", "image:upload", "quota:read"],
    authExpiresAt: "2027-05-15",
    site: "SHEIN-UK",
    currency: "GBP",
    language: "en-GB",
    dailyQuota: 20,
    remainingQuota: 12,
    categoryVersion: "v2026.12.1",
    categorySyncedAt: "2026-12-22 09:28",
    attrTemplateVersion: "tpl-v4.2",
    attrSyncedAt: "2026-12-22 09:28",
  },
  店3: {
    storeId: "店3",
    adapterMode: "mock",
    authStatus: "expiring",
    authScope: ["product:write", "product:audit", "image:upload"],
    authExpiresAt: "2026-12-29",
    site: "SHEIN-DE",
    currency: "EUR",
    language: "de-DE",
    dailyQuota: 20,
    remainingQuota: 8,
    categoryVersion: "v2026.12.1",
    categorySyncedAt: "2026-12-22 09:20",
    attrTemplateVersion: "tpl-v4.2",
    attrSyncedAt: "2026-12-22 09:20",
  },
  店4: {
    storeId: "店4",
    adapterMode: "mock",
    authStatus: "authorized",
    authScope: ["product:write", "product:audit", "image:upload", "quota:read"],
    authExpiresAt: "2027-08-01",
    site: "SHEIN-FR",
    currency: "EUR",
    language: "fr-FR",
    dailyQuota: 20,
    remainingQuota: 14,
    categoryVersion: "v2026.12.1",
    categorySyncedAt: "2026-12-22 09:15",
    attrTemplateVersion: "tpl-v4.2",
    attrSyncedAt: "2026-12-22 09:15",
  },
  店5: {
    storeId: "店5",
    adapterMode: "mock",
    authStatus: "expired",
    authScope: ["product:write"],
    authExpiresAt: "2026-12-10",
    site: "SHEIN-JP",
    currency: "JPY",
    language: "ja-JP",
    dailyQuota: 20,
    remainingQuota: 0,
    categoryVersion: "v2026.11.4",
    categorySyncedAt: "2026-11-28 18:05",
    attrTemplateVersion: "tpl-v4.0",
    attrSyncedAt: "2026-11-28 18:05",
    templateExpired: true,
  },
  店6: {
    storeId: "店6",
    adapterMode: "mock",
    authStatus: "unauthorized",
    authScope: [],
    authExpiresAt: "—",
    site: "SHEIN-AU",
    currency: "AUD",
    language: "en-AU",
    dailyQuota: 20,
    remainingQuota: 20,
    categoryVersion: "未同步",
    categorySyncedAt: "—",
    attrTemplateVersion: "未同步",
    attrSyncedAt: "—",
  },
};

export function getInitialStoreProfile(storeId: string): SheinStoreProfile {
  return (
    INITIAL_STORE_PROFILES[storeId] ?? {
      storeId,
      adapterMode: "mock",
      authStatus: "unauthorized",
      authScope: [],
      authExpiresAt: "—",
      site: "SHEIN-US",
      currency: "USD",
      language: "en-US",
      dailyQuota: 20,
      remainingQuota: 20,
      categoryVersion: "未同步",
      categorySyncedAt: "—",
      attrTemplateVersion: "未同步",
      attrSyncedAt: "—",
    }
  );
}

export class MockSheinProvider implements SheinProvider {
  readonly mode = "mock" as const;
  private profiles: Record<string, SheinStoreProfile>;
  private submittedByIdem = new Map<string, { spuId: string; skcId: string; skuIds: string[]; status: SheinPublishStatus }>();

  constructor(initial?: Record<string, SheinStoreProfile>) {
    this.profiles = { ...INITIAL_STORE_PROFILES, ...(initial ?? {}) };
  }

  async getStoreAuthorizationStatus(storeId: string): Promise<SheinApiResponse<SheinStoreProfile>> {
    await delay(80);
    const profile = this.profiles[storeId] ?? getInitialStoreProfile(storeId);
    return {
      ok: true,
      data: { ...profile },
      requestId: makeReqId("AUTH"),
      message: "演示模拟：已返回店铺授权状态（非真实 SHEIN 接口）",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async syncStoreSites(storeId: string) {
    await delay(80);
    const p = this.profiles[storeId] ?? getInitialStoreProfile(storeId);
    return {
      ok: true,
      data: { site: p.site, currency: p.currency, language: p.language },
      requestId: makeReqId("SITE"),
      message: "演示模拟：已同步站点与币种",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async syncCategoryTree(storeId: string) {
    await delay(100);
    const p = this.profiles[storeId] ?? getInitialStoreProfile(storeId);
    return {
      ok: true,
      data: { version: p.categoryVersion, syncedAt: nowTime() },
      requestId: makeReqId("CAT"),
      message: "演示模拟：已同步类目树版本",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async syncAttributeTemplate(storeId: string, _categoryId: string) {
    await delay(100);
    const p = this.profiles[storeId] ?? getInitialStoreProfile(storeId);
    return {
      ok: true,
      data: {
        version: p.attrTemplateVersion,
        requiredFields: ["title", "material", "size", "image", "price"],
        syncedAt: nowTime(),
      },
      requestId: makeReqId("ATTR"),
      message: "演示模拟：已同步属性模板",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async queryPublishQuota(storeId: string) {
    await delay(80);
    const p = this.profiles[storeId] ?? getInitialStoreProfile(storeId);
    return {
      ok: true,
      data: { dailyQuota: p.dailyQuota, remainingQuota: p.remainingQuota },
      requestId: makeReqId("QUOTA"),
      message: "演示模拟：已查询今日发布额度",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async uploadImage(
    _storeId: string,
    image: string,
    _scenario?: SheinScenario
  ): Promise<SheinApiResponse<{ platformImageId: string }>> {
    await delay(160);
    const suffix = Math.abs(
      Array.from(image || "img").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
    )
      .toString(36)
      .toUpperCase()
      .slice(0, 6);
    return {
      ok: true,
      data: { platformImageId: `MOCK-IMG-${suffix}` },
      requestId: makeReqId("IMG"),
      message: "演示模拟：图片上传成功",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async publishProduct(
    storeId: string,
    productPackage: Record<string, unknown>,
    idempotencyKey: string,
    scenario: SheinScenario = "normal"
  ) {
    await delay(200);
    const existing = this.submittedByIdem.get(idempotencyKey);
    if (existing) {
      return {
        ok: true,
        data: existing,
        requestId: makeReqId("PUB-IDEM"),
        message: "演示模拟：命中幂等键，返回已有发布任务（未重复创建）",
        isDemoMock: true,
        timestamp: nowTime(),
      };
    }

    const baseId = String(productPackage.id || "SKU").replace(/[^A-Za-z0-9]/g, "");
    const storeTag = storeId.replace(/[^0-9A-Za-z]/g, "") || "S";
    const created = {
      spuId: `MOCK-SPU-${storeTag}-${baseId}`,
      skcId: `MOCK-SKC-${storeTag}-${baseId}-01`,
      skuIds: [`MOCK-SKU-${storeTag}-${baseId}-01`],
      status: "auditing" as SheinPublishStatus,
    };

    if (scenario === "timeout_recover") {
      // Simulate request timed out after platform actually received it
      this.submittedByIdem.set(idempotencyKey, created);
      return {
        ok: false,
        requestId: makeReqId("PUB-TO"),
        errorCode: "NETWORK_TIMEOUT",
        message: "网络超时：平台可能已接收商品，请先查询平台状态确认，切勿直接重复提交。",
        isDemoMock: true,
        timestamp: nowTime(),
      };
    }

    this.submittedByIdem.set(idempotencyKey, created);
    return {
      ok: true,
      data: created,
      requestId: makeReqId("PUB"),
      message: "演示模拟：商品已提交，进入平台审核中",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async queryProductAuditStatus(
    _storeId: string,
    _platformProductId: string,
    scenario: SheinScenario = "normal"
  ) {
    await delay(180);
    if (scenario === "reject_attr") {
      return {
        ok: true,
        data: {
          status: "rejected" as SheinPublishStatus,
          rejectCategory: "属性缺失",
          rejectField: "材质/颜色属性",
          errorCode: "MOCK_AUDIT_ATTR_MISSING",
          message: "演示模拟驳回：类目必填属性（材质/颜色）未完整填写，请修复并重新校验后再上架。",
        },
        requestId: makeReqId("AUDIT"),
        message: "演示模拟：平台审核已驳回",
        isDemoMock: true,
        timestamp: nowTime(),
      };
    }
    return {
      ok: true,
      data: {
        status: "published" as SheinPublishStatus,
        message: "演示模拟：平台审核通过，已上架（非真实 SHEIN 回执）",
      },
      requestId: makeReqId("AUDIT"),
      message: "演示模拟：平台审核通过",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async updatePrice(_storeId: string, _platformSkuId: string, _price: number) {
    await delay(80);
    return {
      ok: true,
      data: { updated: true },
      requestId: makeReqId("PRICE"),
      message: "演示模拟：售价已更新",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async updateInventory(_storeId: string, _platformSkuId: string, _quantity: number) {
    await delay(80);
    return {
      ok: true,
      data: { updated: true },
      requestId: makeReqId("INV"),
      message: "演示模拟：库存已更新",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async setListingStatus(_storeId: string, _platformProductId: string, status: "online" | "offline") {
    await delay(80);
    return {
      ok: true,
      data: { status },
      requestId: makeReqId("STATUS"),
      message: `演示模拟：商品状态已切换为 ${status === "online" ? "已上架" : "已下架"}`,
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }

  async handleWebhook(event: SheinWebhookEvent) {
    if (!event.signature || !event.signature.startsWith("sig_demo_")) {
      return {
        ok: false,
        data: { accepted: false, reason: "验签失败：已拒绝未通过签名校验的 Webhook" },
        requestId: makeReqId("WH-REJ"),
        errorCode: "INVALID_SIGNATURE",
        message: "Webhook 验签失败，请求已拒绝。",
        isDemoMock: true,
        timestamp: nowTime(),
      };
    }
    return {
      ok: true,
      data: { accepted: true },
      requestId: makeReqId("WH"),
      message: "演示模拟：Webhook 验签通过",
      isDemoMock: true,
      timestamp: nowTime(),
    };
  }
}

export class RealSheinProvider implements SheinProvider {
  readonly mode = "real_unconfigured" as const;

  private notConfigured<T>(): Promise<SheinApiResponse<T>> {
    return Promise.resolve({
      ok: false,
      requestId: makeReqId("REAL"),
      errorCode: "REAL_AUTH_NOT_CONFIGURED",
      message: "未配置真实 SHEIN 授权，请完成官方开放平台店铺授权后再启用真实 Provider。",
      isDemoMock: false,
      timestamp: nowTime(),
    });
  }

  getStoreAuthorizationStatus() { return this.notConfigured<SheinStoreProfile>(); }
  syncStoreSites() { return this.notConfigured<{ site: string; currency: string; language: string }>(); }
  syncCategoryTree() { return this.notConfigured<{ version: string; syncedAt: string }>(); }
  syncAttributeTemplate() { return this.notConfigured<{ version: string; requiredFields: string[]; syncedAt: string }>(); }
  queryPublishQuota() { return this.notConfigured<{ dailyQuota: number; remainingQuota: number }>(); }
  uploadImage() { return this.notConfigured<{ platformImageId: string }>(); }
  publishProduct() { return this.notConfigured<{ spuId: string; skcId: string; skuIds: string[]; status: SheinPublishStatus }>(); }
  queryProductAuditStatus() { return this.notConfigured<{ status: SheinPublishStatus; message: string }>(); }
  updatePrice() { return this.notConfigured<{ updated: boolean }>(); }
  updateInventory() { return this.notConfigured<{ updated: boolean }>(); }
  setListingStatus() { return this.notConfigured<{ status: "online" | "offline" }>(); }
  handleWebhook() { return this.notConfigured<{ accepted: boolean; reason?: string }>(); }
}
