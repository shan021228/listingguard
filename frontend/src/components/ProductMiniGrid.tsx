import { useState } from "react";
import type { ProductItem } from "../types";

export function ProductMiniGrid({
  title,
  items,
  onClose,
}: {
  title: string;
  items: ProductItem[];
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<ProductItem | null>(null);

  return (
    <div className="glass fade-in" style={{ padding: 16, marginTop: 12 }}>
      <div className="pill-row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <div className="pill-row">
          <b style={{ fontSize: 15 }}>{title}</b>
          <span className="badge b">{items.length} 款</span>
        </div>
        <button className="btn ghost" style={{ padding: "5px 12px", fontSize: 12.5 }} onClick={onClose}>
          收起 ✕
        </button>
      </div>
      {items.length === 0 ? (
        <div style={{ color: "var(--sub)", fontSize: 13 }}>暂无匹配商品</div>
      ) : (
        <div className="prod-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              className={`prod-card ${it.decision}`}
              style={{ textAlign: "left", cursor: "pointer" }}
              onClick={() => setDetail(it)}
            >
              <img src={`/demo_images/${it.image_file}`} alt={it.id} />
              <div className="pill-row" style={{ justifyContent: "space-between", marginTop: 6 }}>
                <b style={{ fontFamily: "var(--num)", fontSize: 12.5 }}>{it.id}</b>
                <span className={`badge ${it.decision === "pass" ? "g" : it.decision === "block" ? "r" : "a"}`} style={{ fontSize: 10.5, padding: "1px 7px" }}>
                  {it.decision === "pass" ? "已导出" : it.decision === "block" ? "已拦截" : "待人工"}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--sub)", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {it.theme} · {it.stage_label}
              </div>
            </button>
          ))}
        </div>
      )}

      {detail && (
        <div className="scrim" onClick={() => setDetail(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="pill-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{detail.id} · {detail.theme}</h2>
              <button className="btn ghost" onClick={() => setDetail(null)}>✕</button>
            </div>
            <img
              src={`/demo_images/${detail.image_file}`}
              alt={detail.id}
              style={{ width: "100%", maxHeight: 260, objectFit: "contain", background: "#f6f4fc", borderRadius: 16, marginTop: 12 }}
            />
            <div className="pill-row" style={{ marginTop: 12 }}>
              <span className={`badge ${detail.decision === "pass" ? "g" : detail.decision === "block" ? "r" : "a"}`}>
                {detail.decision === "pass" ? "已导出" : detail.decision === "block" ? "已拦截" : "待人工"}
              </span>
              <span className="badge n">{detail.stage_label}</span>
              <span className="badge n">{detail.theme}</span>
            </div>
            <p style={{ color: "var(--sub)", lineHeight: 1.65, marginTop: 10 }}>
              <b>原因：</b>{detail.reason || "通过检查，已导出商品包。"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
