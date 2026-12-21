import {
  LayoutGrid,
  Package,
  Layers,
  CheckCircle2,
  Shield,
  Store,
  Cpu,
  BarChart3,
  Clock,
  Settings,
} from "lucide-react";
import type { ModuleId } from "../types";

interface Props {
  active: ModuleId;
  onSelect: (id: ModuleId) => void;
  productCount: number;
  heldCount: number;
  blockedCount: number;
  shopCount: number;
}

const GROUPS: Array<{
  title: string;
  items: Array<{ id: ModuleId; label: string; Icon: typeof LayoutGrid; badgeKey?: "prod" | "held" | "block" | "shop" }>;
}> = [
  {
    title: "运营",
    items: [
      { id: "workbench", label: "工作台", Icon: LayoutGrid },
      { id: "library", label: "商品库", Icon: Package, badgeKey: "prod" },
      { id: "tasks", label: "上架任务", Icon: Layers },
      { id: "approval", label: "审批中心", Icon: CheckCircle2, badgeKey: "held" },
    ],
  },
  {
    title: "风控与店铺",
    items: [
      { id: "compliance", label: "合规中心", Icon: Shield, badgeKey: "block" },
      { id: "shops", label: "店铺管理", Icon: Store, badgeKey: "shop" },
    ],
  },
  {
    title: "系统",
    items: [
      { id: "monitor", label: "Agent 监控", Icon: Cpu },
      { id: "evaluation", label: "数据评测", Icon: BarChart3 },
      { id: "history", label: "历史记录", Icon: Clock },
      { id: "settings", label: "设置", Icon: Settings },
    ],
  },
];

export function Sidebar({ active, onSelect, productCount, heldCount, blockedCount, shopCount }: Props) {
  const badges = { prod: productCount, held: heldCount, block: blockedCount, shop: shopCount };
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z" />
            <path d="M9 12l2 2 4-4" />
          </svg>
        </div>
        <div>
          <b>ListingGuard</b>
          <span>上新智审</span>
        </div>
      </div>
      <nav>
        {GROUPS.map((g) => (
          <div key={g.title}>
            <div className="nav-group">{g.title}</div>
            {g.items.map(({ id, label, Icon, badgeKey }) => (
              <button
                key={id}
                className={`nav-item${active === id ? " active" : ""}`}
                onClick={() => onSelect(id)}
              >
                <Icon size={17} opacity={active === id ? 1 : 0.72} />
                <span>{label}</span>
                {badgeKey && (
                  <span className={`nav-dot${badgeKey === "held" && heldCount > 0 ? " warn" : ""}`}>
                    {badges[badgeKey]}
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
