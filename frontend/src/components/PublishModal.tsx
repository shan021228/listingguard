import { useState } from "react";
import { ALL_STORES } from "../data/intake";
import type { ProductItem } from "../types";

export interface PublishReceipt {
  productId: string;
  store: string;
  publishedAt: string;
  receiptId: string;
}

interface Props {
  candidates: ProductItem[];
  skippedCount?: number;
  defaultStore?: string;
  onConfirm: (receipts: PublishReceipt[]) => void;
  onCancel: () => void;
}

export function PublishModal({ candidates, skippedCount = 0, defaultStore, onConfirm, onCancel }: Props) {
  const [store, setStore] = useState(defaultStore || ALL_STORES[0]);
  const [phase, setPhase] = useState<"confirm" | "publishing" | "done">("confirm");
  const [stepIdx, setStepIdx] = useState(0);
  const [receipts, setReceipts] = useState<PublishReceipt[]>([]);

  const eligible = candidates.filter((c) => c.decision === "pass");
  const totalSkipped = skippedCount + (candidates.length - eligible.length);

  const handlePublish = async () => {
    if (eligible.length === 0) return;
    setPhase("publishing");
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setStepIdx(1);
    await sleep(320);
    setStepIdx(2);
    await sleep(340);
    setStepIdx(3);
    await sleep(320);
    const now = new Date().toLocaleString("zh-CN", { hour12: false });
    const stamp = Date.now().toString().slice(-6);
    const list: PublishReceipt[] = eligible.map((it, i) => ({
      productId: it.id,
      store,
      publishedAt: now,
      receiptId: `SHN-${stamp}-${String(i + 1).padStart(2, "0")}`,
    }));
    setReceipts(list);
    setPhase("done");
    onConfirm(list);
  };

  return (
    <div className="scrim" onClick={phase === "publishing" ? undefined : onCancel}>
      <div
        className="modal"
        style={{ width: "min(720px, 94vw)", maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
            {phase === "done"
              ? "发布完成 · 平台回执"
              : phase === "publishing"
              ? "正在通过平台官方 API 发布…"
              : `人工审核确认上架（${eligible.length} 款）`}
          </h2>
          {phase !== "publishing" && (
            <button className="btn ghost" style={{ padding: "5px 12px" }} onClick={onCancel}>✕</button>
          )}
        </div>

        {phase === "confirm" && (
          <>
            <div className="pill-row" style={{ marginBottom: 12 }}>
              <span className="badge b">发布通道：平台官方 API（演示模拟）</span>
              {totalSkipped > 0 && (
                <span className="badge a">已自动跳过异常/拦截款 {totalSkipped} 款</span>
              )}
              <span className="badge g">未经确认不会发布</span>
            </div>

            <div className="field-wrap" style={{ marginBottom: 12 }}>
              <label className="field-lbl">目标上架店铺</label>
              <div className="pill-row">
                {ALL_STORES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`pick-chip${store === s ? " active" : ""}`}
                    onClick={() => setStore(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gap: 8, maxHeight: 320, overflowY: "auto", marginBottom: 16 }}>
              {eligible.map((it) => (
                <div
                  key={it.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 12px",
                    borderRadius: 14,
                    background: "rgba(246, 244, 252, 0.88)",
                    border: "1px solid var(--line-soft)",
                  }}
                >
                  <img
                    src={`/demo_images/${it.image_file}`}
                    alt={it.id}
                    style={{ width: 72, height: 50, objectFit: "contain", background: "#fff", borderRadius: 10, padding: 2, flex: "0 0 72px" }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {it.id} · {it.package?.title || `${it.theme}背景布`}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--sub)", fontWeight: 700, marginTop: 3 }}>
                      店铺：{store} · 售价：{it.cost_cents ? `¥${(it.cost_cents / 100).toFixed(0)}` : "¥28"}
                    </div>
                  </div>
                  <span className="badge g" style={{ flex: "0 0 auto" }}>合规通过</span>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button type="button" className="btn ghost" onClick={onCancel}>取消</button>
              <button type="button" className="btn primary" disabled={eligible.length === 0} onClick={handlePublish}>
                确认上架（{eligible.length} 款）
              </button>
            </div>
          </>
        )}

        {phase === "publishing" && (
          <div className="verify-list" style={{ margin: "8px 0 12px" }}>
            {[
              "连接平台官方授权 API",
              `校验 ${store} 上架权限与类目`,
              `提交 ${eligible.length} 款商品包并等待回执`,
            ].map((label, i) => {
              const st = stepIdx > i + 1 ? "pass" : stepIdx === i + 1 ? "running" : "idle";
              return (
                <div key={label} className={`verify-item ${st}`}>
                  <span className="verify-ico">{st === "pass" ? "✓" : st === "running" ? "…" : i + 1}</span>
                  <div style={{ flex: 1, fontWeight: 800, fontSize: 13.5 }}>{label}</div>
                  <span className={`badge ${st === "pass" ? "g" : st === "running" ? "b" : "n"}`}>
                    {st === "pass" ? "完成" : st === "running" ? "执行中" : "等待"}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {phase === "done" && (
          <>
            <div className="glass" style={{ padding: 14, background: "var(--green-bg)", border: "1px solid rgba(18,154,82,.3)", marginBottom: 14 }}>
              <b style={{ color: "var(--green)", fontSize: 14.5 }}>
                ✓ 已成功上架 {receipts.length} 款至 {store}（演示模拟回执）
              </b>
            </div>
            <div style={{ display: "grid", gap: 6, maxHeight: 280, overflowY: "auto", marginBottom: 14 }}>
              {receipts.map((r) => (
                <div key={r.receiptId} className="todo-row" style={{ fontSize: 13 }}>
                  <b style={{ fontFamily: "var(--num)" }}>{r.productId}</b>
                  <span className="badge g">已上架</span>
                  <span style={{ color: "var(--sub)", fontWeight: 700 }}>{r.store}</span>
                  <span style={{ color: "var(--faint)", fontFamily: "var(--num)", marginLeft: "auto" }}>
                    {r.receiptId} · {r.publishedAt}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="btn primary" onClick={onCancel}>完成</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
