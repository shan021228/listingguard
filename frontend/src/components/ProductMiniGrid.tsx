import type { ProductItem } from "../types";

export function ProductMiniGrid({
  title,
  items,
  onClose,
  onInspectProduct,
}: {
  title: string;
  items: ProductItem[];
  onClose: () => void;
  onInspectProduct?: (item: ProductItem) => void;
}) {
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
        <div className="prod-grid" style={{ gap: 12 }}>
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              className={`prod-card ${it.decision}`}
              onClick={() => onInspectProduct?.(it)}
            >
              <div className="pc-thumb">
                <img src={it.image_url || `/demo_images/${it.image_file}`} alt={it.id} />
              </div>
              <div className="pc-meta">
                <div className="pc-line1">
                  <b>{it.id}</b>
                  <span
                    className={`badge ${it.in_season_pool ? "b" : it.decision === "pass" ? "g" : it.decision === "block" ? "r" : "a"}`}
                    style={{ fontSize: 10.5, padding: "2px 8px" }}
                  >
                    {it.in_season_pool ? "季节待上架" : it.decision === "pass" ? "待上架" : it.decision === "block" ? "已拦截" : "待人工"}
                  </span>
                </div>
                <div className="pc-line2">{it.theme || "通用"} · {it.style || "常规"}</div>
                <div className="pc-line3">{it.reason || it.stage_label}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
