import { useState } from "react";

interface Props {
  blocked: number;
  exported: number;
  held: number;
  seasonPool?: number;
  published?: number;
  size?: number;
  centerLabel?: string;
}

export function Donut({ blocked, exported, held, seasonPool = 0, published = 0, size = 148, centerLabel = "本批款数" }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const sum = blocked + exported + published + held + seasonPool;
  const total = Math.max(1, sum);
  const r = 64;
  const c = 2 * Math.PI * r;
  const segs = [
    { key: "block", val: blocked, color: "#e03a2f" },
    { key: "pass", val: exported, color: "#1d9e57" },
    ...(published > 0 ? [{ key: "published", val: published, color: "#5b5bd6" }] : []),
    { key: "hold", val: held, color: "#e8a33d" },
    ...(seasonPool > 0 ? [{ key: "season", val: seasonPool, color: "#60a5fa" }] : []),
  ];
  let offset = 0;

  return (
    <div className="donut-box" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 160 160" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(90,100,160,.13)" strokeWidth="20" />
        {segs.map((s) => {
          const len = (s.val / total) * c;
          const dashOffset = -offset;
          offset += len;
          const dim = hover !== null && hover !== s.key;
          return (
            <circle
              key={s.key}
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hover === s.key ? 24 : 20}
              strokeDasharray={`${len} ${c}`}
              strokeDashoffset={dashOffset}
              style={{ opacity: dim ? 0.28 : 1, transition: "all 0.35s cubic-bezier(.22,.9,.28,1)", cursor: "pointer" }}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
      </svg>
      <div className="donut-center">
        <b>{sum}</b>
        <span>{centerLabel}</span>
      </div>
    </div>
  );
}
