export type SheinAuthStatus = "unauthorized" | "authorized" | "expiring" | "expired";

export type SheinPublishStatus =
  | "unpublished"
  | "validating"
  | "uploading_image"
  | "submitting"
  | "confirming"
  | "auditing"
  | "published"
  | "rejected"
  | "failed"
  | "delisted";

export type SheinScenario =
  | "normal"
  | "reject_attr"
  | "quota_exceeded"
  | "auth_expired"
  | "timeout_recover";

export type SheinWebhookEventType =
  | "product.received"
  | "product.audit_passed"
  | "product.audit_rejected"
  | "product.price_alert"
  | "product.listing_changed"
  | "quota.updated";

export interface SheinApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  requestId: string;
  errorCode?: string;
  message: string;
  isDemoMock: boolean;
  timestamp: string;
}

export interface SheinStoreProfile {
  storeId: string;
  adapterMode: "mock" | "real_unconfigured";
  authStatus: SheinAuthStatus;
  authScope: string[];
  authExpiresAt: string;
  site: string;
  currency: string;
  language: string;
  dailyQuota: number;
  remainingQuota: number;
  categoryVersion: string;
  categorySyncedAt: string;
  attrTemplateVersion: string;
  attrSyncedAt: string;
  templateExpired?: boolean;
}

export interface SheinValidationIssue {
  code: string;
  field: string;
  message: string;
  fixHint: string;
}

export interface SheinStepLog {
  step: "validation" | "upload_image" | "submit" | "confirm" | "audit" | "webhook";
  status: "ok" | "pending" | "failed" | "rejected" | "skipped";
  time: string;
  requestId: string;
  message: string;
}

export interface SheinPlatformMapping {
  localProductId: string;
  storeId: string;
  site: string;
  currency: string;
  spuId: string | null;
  skcId: string | null;
  skuIds: string[];
  publishStatus: SheinPublishStatus;
  idempotencyKey: string;
  packageVersion: string;
  requestId: string;
  submittedAt: string | null;
  auditUpdatedAt: string | null;
  rejectCategory: string | null;
  rejectField: string | null;
  rawErrorCode: string | null;
  errorMessage: string | null;
  retryCount: number;
  nextRetryAt: string | null;
  finalFailureReason: string | null;
  failedStep: "validation" | "upload_image" | "submit" | "confirm" | "audit" | null;
  validationIssues: SheinValidationIssue[];
  stepLogs: SheinStepLog[];
  lastEventTimestamp: number;
  isDemoMock: boolean;
}

export interface SheinWebhookEvent {
  eventId: string;
  eventType: SheinWebhookEventType;
  storeId: string;
  localProductId: string;
  platformProductId: string | null;
  status?: SheinPublishStatus;
  reasonCategory?: string;
  reasonField?: string;
  errorCode?: string;
  message: string;
  timestamp: number;
  signature: string;
}

export interface SheinProvider {
  readonly mode: "mock" | "real_unconfigured";
  getStoreAuthorizationStatus(storeId: string): Promise<SheinApiResponse<SheinStoreProfile>>;
  syncStoreSites(storeId: string): Promise<SheinApiResponse<{ site: string; currency: string; language: string }>>;
  syncCategoryTree(storeId: string): Promise<SheinApiResponse<{ version: string; syncedAt: string }>>;
  syncAttributeTemplate(
    storeId: string,
    categoryId: string
  ): Promise<SheinApiResponse<{ version: string; requiredFields: string[]; syncedAt: string }>>;
  queryPublishQuota(storeId: string): Promise<SheinApiResponse<{ dailyQuota: number; remainingQuota: number }>>;
  uploadImage(
    storeId: string,
    image: string,
    scenario?: SheinScenario
  ): Promise<SheinApiResponse<{ platformImageId: string }>>;
  publishProduct(
    storeId: string,
    productPackage: Record<string, unknown>,
    idempotencyKey: string,
    scenario?: SheinScenario
  ): Promise<SheinApiResponse<{ spuId: string; skcId: string; skuIds: string[]; status: SheinPublishStatus }>>;
  queryProductAuditStatus(
    storeId: string,
    platformProductId: string,
    scenario?: SheinScenario
  ): Promise<
    SheinApiResponse<{
      status: SheinPublishStatus;
      rejectCategory?: string;
      rejectField?: string;
      errorCode?: string;
      message: string;
    }>
  >;
  updatePrice(storeId: string, platformSkuId: string, price: number): Promise<SheinApiResponse<{ updated: boolean }>>;
  updateInventory(
    storeId: string,
    platformSkuId: string,
    quantity: number
  ): Promise<SheinApiResponse<{ updated: boolean }>>;
  setListingStatus(
    storeId: string,
    platformProductId: string,
    status: "online" | "offline"
  ): Promise<SheinApiResponse<{ status: "online" | "offline" }>>;
  handleWebhook(
    event: SheinWebhookEvent
  ): Promise<SheinApiResponse<{ accepted: boolean; reason?: string }>>;
}
