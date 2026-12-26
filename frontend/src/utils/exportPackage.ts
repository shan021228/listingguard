import type { ProductItem } from "../types";
import type { StorePublishEntry } from "../components/PublishModal";
import { ALL_STORES } from "../data/intake";

function buildPackageRow(item: ProductItem, publishEntries: Record<string, StorePublishEntry>) {
  const pkg = item.package;
  const publishedStores = ALL_STORES.filter((s) => publishEntries[`${item.id}__${s}`]?.status === "published");
  const priceYuan =
    pkg?.skus?.[0]?.price_yuan ??
    (typeof pkg?.activity_price === "number"
      ? pkg.activity_price
      : item.cost_cents
      ? Number(((item.cost_cents / 100) * 2.2).toFixed(2))
      : 26.4);

  return {
    id: item.id,
    title: pkg?.title || `${item.theme || "通用"} ${item.style || "背景布"}`,
    theme: item.theme || "通用",
    material: pkg?.material || item.material || "涤纶",
    size: pkg?.size || item.size || "150x210cm",
    decision: item.decision,
    status: publishedStores.length > 0 ? `已上架(${publishedStores.length}/6店)` : item.stage_label || item.status_label,
    risk_level: item.risk_badge || item.risk_level,
    price_yuan: priceYuan,
    category_path: (pkg?.category_path ?? ["背景布"]).join(" / "),
    sku_codes: (pkg?.skus ?? []).map((s) => s.code || `${item.id}-STD`).join("; "),
    bullets: (pkg?.bullets ?? []).join(" | "),
    published_stores: publishedStores.join("、") || "未上架",
    reason: item.reason || "",
  };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportProductsAsJson(
  items: ProductItem[],
  publishEntries: Record<string, StorePublishEntry>,
  filename?: string
) {
  const rows = items.map((it) => buildPackageRow(it, publishEntries));
  const payload = {
    exported_at: new Date().toISOString(),
    count: rows.length,
    note: "ListingGuard 上新商品包导出（演示模式）",
    items: rows,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, filename || `listingguard_packages_${stamp}.json`);
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportProductsAsCsv(
  items: ProductItem[],
  publishEntries: Record<string, StorePublishEntry>,
  filename?: string
) {
  const headers = [
    "款号",
    "商品标题",
    "主题",
    "材质",
    "尺寸",
    "处置状态",
    "风险等级",
    "建议售价(元)",
    "类目路径",
    "SKU编码",
    "卖点文案",
    "已上架店铺",
    "审核与合规说明",
  ];
  const rows = items.map((it) => {
    const r = buildPackageRow(it, publishEntries);
    return [
      r.id,
      r.title,
      r.theme,
      r.material,
      r.size,
      r.status,
      r.risk_level,
      r.price_yuan,
      r.category_path,
      r.sku_codes,
      r.bullets,
      r.published_stores,
      r.reason,
    ].map(csvCell);
  });
  const csv = "\uFEFF" + [headers.map(csvCell).join(","), ...rows.map((r) => r.join(","))].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, filename || `listingguard_packages_${stamp}.csv`);
}
