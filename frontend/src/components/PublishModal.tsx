import { useMemo, useState } from "react";
import { ALL_STORES } from "../data/intake";
import type { SheinStoreProfile } from "../shein/types";
import type { ProductItem } from "../types";

export interface StorePublishEntry {
  productId: string;
  store: string;
  status: "publishing" | "published" | "failed";
  title: string;
  priceYuan: number;
  publishedAt?: string;
  receiptId?: string;
  error?: string;
}

export const STORE_META: Record<string, { label: string; prefix: string; delta: number }> = {
  店1: { label: "节日主题店", prefix: "【节日热卖】", delta: 0 },
  店2: { label: "日常家居店", prefix: "【家居装饰】", delta: 2 },
  店3: { label: "派对布置店", prefix: "【派对必入】", delta: 4 },
  店4: { label: "婚礼花艺店", prefix: "【氛围布置】", delta: 6 },
  店5: { label: "摄影棚拍店", prefix: "【影棚精选】", delta: 3 },
  店6: { label: "季节限定店", prefix: "【当季上新】", delta: 5 },
};

export function variantForStore(it: ProductItem, store: string): { title: string; priceYuan: number } {
  const meta = STORE_META[store] || { label: store, prefix: "", delta: 0 };
  const baseTitle = it.package?.title || `${it.theme}背景布 ${it.size || "150×200cm"}`;
  const basePrice = it.cost_cents ? Math.max(18, Math.round((it.cost_cents / 100) * 2.2)) : 28;
  return {
    title: `${meta.prefix}${baseTitle}`,
    priceYuan: basePrice + meta.delta,
  };
}

interface Props {
  candidates: ProductItem[];
  skippedCount?: number;
  preferredStoresByProduct?: Record<string, string[]>;
  sheinProfiles?: Record<string, SheinStoreProfile>;
  existingMap: Record<string, StorePublishEntry>;
  onUpdateEntries: (entries: StorePublishEntry[]) => void;
  onClose: () => void;
}

function getStoreBlockReason(store: string, profiles?: Record<string, SheinStoreProfile>): string | null {
  const sp = profiles?.[store];
  if (!sp) return null;
  if (sp.authStatus === "unauthorized") return "未授权";
  if (sp.authStatus === "expired") return "授权已过期";
  if (sp.remainingQuota <= 0) return "额度不足 (0)";
  return null;
}

export function PublishModal({ candidates, skippedCount = 0, preferredStoresByProduct = {}, sheinProfiles, existingMap, onUpdateEntries, onClose }: Props) {
  const eligible = useMemo(() => candidates.filter((c) => c.decision === "pass"), [candidates]);
  const totalSkipped = skippedCount + (candidates.length - eligible.length);

  // 严格继承对话阶段所选店铺，并自动跳过授权失效/未授权/额度不足的店铺
  const [checkedKeys, setCheckedKeys] = useState<string[]>(() => {
    const out: string[] = [];
    eligible.forEach((it) => {
      const targetStores =
        preferredStoresByProduct[it.id] && preferredStoresByProduct[it.id].length > 0
          ? preferredStoresByProduct[it.id]
          : [ALL_STORES[0]];
      targetStores.forEach((s) => {
        if (getStoreBlockReason(s, sheinProfiles)) return;
        const key = `${it.id}__${s}`;
        if (existingMap[key]?.status !== "published" && existingMap[key]?.status !== "publishing") {
          out.push(key);
        }
      });
    });
    return out;
  });

  const [phase, setPhase] = useState<"confirm" | "publishing" | "done">("confirm");
  const [results, setResults] = useState<StorePublishEntry[]>([]);
  const [retryingKey, setRetryingKey] = useState<string | null>(null);

  const toggleKey = (key: string) => {
    const store = key.split("__")[1];
    if (getStoreBlockReason(store, sheinProfiles)) return;
    if (existingMap[key]?.status === "published" || existingMap[key]?.status === "publishing") return;
    setCheckedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handlePublish = async () => {
    if (phase === "publishing" || checkedKeys.length === 0) return;
    setPhase("publishing");

    const targets: StorePublishEntry[] = [];
    checkedKeys.forEach((key) => {
      // 防重复发布：已上架或上架中的款×店不再生成第二条记录
      if (existingMap[key]?.status === "published" || existingMap[key]?.status === "publishing") return;
      const [productId, store] = key.split("__");
      const it = eligible.find((x) => x.id === productId);
      if (!it || !store) return;
      const v = variantForStore(it, store);
      targets.push({
        productId,
        store,
        status: "publishing",
        title: v.title,
        priceYuan: v.priceYuan,
      });
    });

    if (targets.length === 0) {
      setPhase("confirm");
      return;
    }

    onUpdateEntries(targets);
    setResults(targets);

    await new Promise((r) => setTimeout(r, 650));

    const now = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const stamp = Date.now().toString().slice(-5);
    const finalized: StorePublishEntry[] = targets.map((t, i) => ({
      ...t,
      status: "published",
      publishedAt: now,
      receiptId: `DEMO-${stamp}-${String(i + 1).padStart(2, "0")}`,
    }));

    setResults(finalized);
    onUpdateEntries(finalized);
    setPhase("done");
  };

  const handleRetryOne = async (entry: StorePublishEntry) => {
    const key = `${entry.productId}__${entry.store}`;
    setRetryingKey(key);
    const running: StorePublishEntry = { ...entry, status: "publishing", error: undefined };
    onUpdateEntries([running]);
    setResults((prev) => prev.map((r) => (`${r.productId}__${r.store}` === key ? running : r)));
    await new Promise((r) => setTimeout(r, 500));
    const ok: StorePublishEntry = {
      ...entry,
      status: "published",
      publishedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
      receiptId: `DEMO-${Date.now().toString().slice(-5)}-R`,
      error: undefined,
    };
    onUpdateEntries([ok]);
    setResults((prev) => prev.map((r) => (`${r.productId}__${r.store}` === key ? ok : r)));
    setRetryingKey(null);
  };

  return (
    <div className="scrim" onClick={phase === "publishing" ? undefined : onClose}>
      <div
        className="modal"
        style={{ width: "min(780px, 95vw)", maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
            {phase === "done"
              ? "上架回执（演示模拟）"
              : phase === "publishing"
              ? "上架中…正在提交至选定店铺"
              : `发布前核对 · 确认上架（${eligible.length} 款）`}
          </h2>
          {phase !== "publishing" && (
            <button type="button" className="btn ghost" style={{ padding: "5px 12px" }} onClick={onClose}>✕</button>
          )}
        </div>

        <div className="pill-row" style={{ marginBottom: 12 }}>
          <span className="badge b">演示模拟 · 未接通真实 SHEIN API</span>
          <span className="badge g">不收集店铺账号密码</span>
          {totalSkipped > 0 && <span className="badge a">已跳过异常/拦截款 {totalSkipped} 款</span>}
        </div>

        {phase === "confirm" && (
          <>
            <div style={{ display: "grid", gap: 12, maxHeight: 420, overflowY: "auto", marginBottom: 16 }}>
              {eligible.map((it) => {
                const publishedCount = ALL_STORES.filter((s) => existingMap[`${it.id}__${s}`]?.status === "published").length;
                return (
                  <div
                    key={it.id}
                    style={{
                      padding: 12,
                      borderRadius: 16,
                      background: "rgba(246, 244, 252, 0.85)",
                      border: "1px solid var(--line-soft)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                      <img
                        src={it.image_url || `/demo_images/${it.image_file}`}
                        alt={it.id}
                        style={{ width: 68, height: 48, objectFit: "contain", background: "#fff", borderRadius: 10, padding: 2, flex: "0 0 68px" }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 14 }}>{it.id} · {it.theme}背景布</div>
                        <div style={{ fontSize: 12, color: "var(--sub)", fontWeight: 700, marginTop: 2 }}>
                          已上架 {publishedCount}/6 店 · 状态仅存会话，刷新恢复待上架
                        </div>
                      </div>
                      <span className="badge g">合规通过</span>
                    </div>

                    <div style={{ display: "grid", gap: 6 }}>
                      {ALL_STORES.map((store) => {
                        const key = `${it.id}__${store}`;
                        const existing = existingMap[key];
                        const isPublished = existing?.status === "published";
                        const isPublishing = existing?.status === "publishing";
                        const blockReason = getStoreBlockReason(store, sheinProfiles);
                        const isDisabled = isPublished || isPublishing || Boolean(blockReason);
                        const isChecked = checkedKeys.includes(key);
                        const v = variantForStore(it, store);
                        return (
                          <label
                            key={key}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "7px 10px",
                              borderRadius: 10,
                              background: isPublished ? "rgba(18,154,82,.08)" : blockReason ? "rgba(224,58,47,.06)" : "#fff",
                              border: isChecked ? "1.5px solid rgba(91,91,214,.55)" : "1px solid var(--line-soft)",
                              cursor: isDisabled ? "not-allowed" : "pointer",
                              opacity: isPublished || blockReason ? 0.72 : 1,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isPublished || isChecked}
                              disabled={isDisabled}
                              onChange={() => toggleKey(key)}
                            />
                            <span style={{ fontWeight: 800, fontSize: 12.5, flex: "0 0 98px" }}>
                              {store} · {STORE_META[store]?.label}
                            </span>
                            <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {v.title}
                            </span>
                            <span style={{ fontFamily: "var(--num)", fontWeight: 800, color: "var(--blue)", fontSize: 13 }}>
                              ¥{v.priceYuan}
                            </span>
                            <span className={`badge ${isPublished ? "g" : blockReason ? "r" : isPublishing ? "b" : "n"}`} style={{ fontSize: 10.5, padding: "2px 7px" }}>
                              {isPublished ? "已上架" : blockReason ? blockReason : isPublishing ? "上架中" : "待上架"}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button type="button" className="btn ghost" onClick={onClose}>取消</button>
              <button
                type="button"
                className="btn primary"
                disabled={checkedKeys.length === 0}
                onClick={handlePublish}
              >
                确认上架（{checkedKeys.length} 条店款）
              </button>
            </div>
          </>
        )}

        {(phase === "publishing" || phase === "done") && (
          <>
            <div style={{ display: "grid", gap: 8, maxHeight: 340, overflowY: "auto", marginBottom: 14 }}>
              {results.map((r) => {
                const key = `${r.productId}__${r.store}`;
                return (
                  <div key={key} className="todo-row" style={{ fontSize: 13 }}>
                    <b style={{ fontFamily: "var(--num)" }}>{r.productId}</b>
                    <span className="badge b">{r.store}</span>
                    <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--sub)", fontWeight: 700 }}>
                      {r.title} · ¥{r.priceYuan}
                    </span>
                    <span className={`badge ${r.status === "published" ? "g" : r.status === "failed" ? "r" : "b"}`}>
                      {r.status === "published" ? "已上架" : r.status === "failed" ? "上架失败" : "上架中"}
                    </span>
                    {r.status === "published" && (
                      <span style={{ color: "var(--faint)", fontFamily: "var(--num)", fontSize: 11.5 }}>
                        {r.receiptId} · {r.publishedAt}
                      </span>
                    )}
                    {r.status === "failed" && (
                      <button
                        type="button"
                        className="btn primary"
                        style={{ padding: "4px 10px", fontSize: 11.5 }}
                        disabled={retryingKey === key}
                        onClick={() => handleRetryOne(r)}
                      >
                        {retryingKey === key ? "重试中…" : "重试该店"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="btn primary" disabled={phase === "publishing"} onClick={onClose}>
                {phase === "publishing" ? "上架中…" : "完成"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
