export type Decision = "pass" | "block" | "hold";
export type ModuleId =
  | "workbench"
  | "library"
  | "tasks"
  | "approval"
  | "compliance"
  | "shops"
  | "settings";

export interface ProductItem {
  id: string;
  group: string;
  expected: Decision;
  decision: Decision;
  risk_level: string;
  expected_risk_level?: string | null;
  stage: string;
  stage_label: string;
  status_label: string;
  risk_badge: string;
  reason: string;
  injection_recorded?: boolean;
  theme: string;
  style: string;
  size: string;
  material: string;
  cost_cents?: number;
  image_file: string;
  package?: { title?: string; bullets?: string[] } | null;
}

export interface ShopEvent {
  time: string;
  tone: "green" | "purple" | "yellow" | "gray";
  title: string;
  detail: string;
}

export interface ShopCard {
  id: string;
  name: string;
  platform: string;
  position: string;
  enabled: boolean;
  connection_status: string;
  is_demo_bound: boolean;
  daily_cap: number;
  allocated: number;
  progress_pct: number;
  blocked_est: number;
  held_est: number;
  spark_exposure: number[];
  spark_conv: number[];
  spark_compliance: number[];
  status_label: string;
  events: ShopEvent[];
}

export interface IntakeTask {
  id: string;
  source: "对话找品" | "上传设计" | "SHEIN联网";
  title: string;
  theme: string;
  stores: string[];
  stage: "合规预检" | "类目属性" | "定价" | "人工审批" | "已导出" | "已上架" | "已拦截";
  human_node: string;
  risk: "low" | "medium";
  note: string;
  created_at: string;
  price_yuan?: number;
  image_file?: string;
  auto_approved?: boolean;
  user_edited?: boolean;
}

export interface DemoApprovalRecord {
  product_id: string;
  result: "通过" | "驳回";
  approver: string;
  reason: string;
  decided_at: string;
}

export interface BootstrapData {
  readonly: boolean;
  run_date: string;
  vision_model: string;
  text_model: string;
  coverage: string;
  correct_count: number;
  a_high_count: number;
  a_low_count: number;
  a_high_recall: number;
  a_low_false_kill: number;
  counts: { exported: number; blocked: number; held: number };
  products: ProductItem[];
  tasks: Array<{
    id: string;
    theme: string;
    raw_stage: string;
    stage_label: string;
    risk: string;
    risk_badge: string;
    created_at: string;
    done: boolean;
  }>;
  compliance: {
    blocked: number;
    held: number;
    layers: Array<{ 检查层: string; 处置: string; 商品数: number; stage_label: string }>;
    citations: Array<{ 编号: string; 检查层: string; 理由与判例: string; 时间: string }>;
  };
  shops: {
    cards: ShopCard[];
    summary: Array<{ 店铺: string; 已分配商品数: number; 最近分配: string }>;
    assignments: Array<{
      店铺: string;
      商品编号: string;
      标题: string;
      "价格（分）": number;
      状态: string;
      原因: string;
      分配时间: string;
    }>;
  };
  monitor: {
    meta: { run_id: string; run_type: string; status: string } | null;
    summary: Array<{
      Agent: string;
      调用次数: number;
      平均耗时毫秒: number | null;
      pass: number;
      block: number;
      hold: number;
      skip: number;
    }>;
    rows: Array<Record<string, string | number | null>>;
  };
  evaluation: {
    groups: Array<{ group: string; correct: number; total: number; rate: number }>;
    badcases: ProductItem[];
  };
  history: {
    evaluations: Array<{ 文件: string; 大小字节: number; 修改时间: number }>;
    approvals: Array<Record<string, string>>;
  };
}
