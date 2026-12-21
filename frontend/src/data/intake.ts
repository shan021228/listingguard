export interface CandidateItem {
  id: string;
  title: string;
  theme: string;
  tags: string[];
  price_yuan: number;
  price_estimated?: boolean;
  image_file: string;
  image_url?: string;
  url?: string;
  source: string;
  is_live?: boolean;
  match_reason?: string;
}

export const ALL_STORES = ["店1", "店2", "店3", "店4", "店5", "店6"];
export const PLATFORMS = ["SHEIN", "Temu", "亚马逊", "速卖通"] as const;
export const SUPPORTED_THEMES = ["新年", "圣诞节", "万圣节", "生日", "婚礼花墙", "日常"];

export const PLACEHOLDER_CANDIDATES: CandidateItem[] = [
  { id: "CAND-NY1", title: "新年烟花背景布", theme: "新年", tags: ["新年", "春节", "元旦", "跨年", "烟花", "拍照", "背景布"], price_yuan: 28, image_file: "E33_新年烟花.jpg", source: "演示候选数据" },
  { id: "CAND-NY2", title: "黑金跨年派对背景布", theme: "新年", tags: ["新年", "跨年", "元旦", "派对", "拍照", "背景布", "气球"], price_yuan: 26, image_file: "DEMO_NY_黑金跨年.jpg", source: "演示候选数据" },
  { id: "CAND-XM1", title: "圣诞树雪花背景布", theme: "圣诞节", tags: ["圣诞节", "圣诞", "雪花", "雪景", "拍照", "背景布"], price_yuan: 32, image_file: "E06_圣诞树雪花.jpg", source: "演示候选数据" },
  { id: "CAND-XM2", title: "姜饼屋圣诞背景布", theme: "圣诞节", tags: ["圣诞节", "圣诞", "姜饼", "拍照", "背景布"], price_yuan: 26, image_file: "E15_姜饼屋.jpg", source: "演示候选数据" },
  { id: "CAND-XM3", title: "圣诞雪人背景布", theme: "圣诞节", tags: ["圣诞节", "圣诞", "雪人", "雪景", "拍照", "背景布"], price_yuan: 29, image_file: "E26_圣诞雪人.jpg", source: "演示候选数据" },
  { id: "CAND-HW1", title: "南瓜蜘蛛网背景布", theme: "万圣节", tags: ["万圣节", "南瓜", "蝙蝠", "拍照", "背景布", "派对"], price_yuan: 28, image_file: "E01_南瓜蜘蛛网.jpg", source: "演示候选数据" },
  { id: "CAND-HW2", title: "万圣城堡南瓜背景布", theme: "万圣节", tags: ["万圣节", "城堡", "南瓜", "蝙蝠", "拍照", "背景布"], price_yuan: 21, image_file: "E10_蝙蝠城堡.jpg", source: "演示候选数据" },
  { id: "CAND-HW3", title: "幽灵南瓜背景布", theme: "万圣节", tags: ["万圣节", "幽灵", "南瓜", "拍照", "背景布", "派对"], price_yuan: 25, image_file: "E27_幽灵南瓜.jpg", source: "演示候选数据" },
  { id: "CAND-BD1", title: "生日气球背景布", theme: "生日", tags: ["生日", "庆生", "气球", "拍照", "背景布", "派对"], price_yuan: 24, image_file: "E05_生日气球.jpg", source: "演示候选数据" },
  { id: "CAND-BD2", title: "生日彩带气球背景布", theme: "生日", tags: ["生日", "庆生", "气球", "彩带", "拍照", "背景布"], price_yuan: 27, image_file: "E28_生日气球彩带.jpg", source: "演示候选数据" },
  { id: "CAND-DL1", title: "热带绿叶背景布", theme: "日常", tags: ["日常", "热带", "绿叶", "拍照", "背景布", "简约"], price_yuan: 22, image_file: "E17_热带绿叶.jpg", source: "演示候选数据" },
  { id: "CAND-DL2", title: "星星月亮日常背景布", theme: "日常", tags: ["日常", "星星", "月亮", "拍照", "背景布", "简约"], price_yuan: 25, image_file: "E30_星星月亮.jpg", source: "演示候选数据" },
  { id: "CAND-DL3", title: "蓝色星空背景布", theme: "日常", tags: ["日常", "星空", "银河", "拍照", "背景布", "简约"], price_yuan: 24, image_file: "E19_星空银河.jpg", source: "演示候选数据" },
  { id: "CAND-WD1", title: "婚礼花墙背景布", theme: "婚礼花墙", tags: ["婚礼", "花墙", "婚庆", "拍照", "背景布"], price_yuan: 38, image_file: "E09_婚礼花墙.jpg", source: "演示候选数据" },
  { id: "CAND-WD2", title: "婚礼花环背景布", theme: "婚礼花墙", tags: ["婚礼", "花环", "花墙", "婚庆", "拍照", "背景布"], price_yuan: 34, image_file: "E29_婚礼花环.jpg", source: "演示候选数据" },
];

const THEME_MAP: Array<[string, string[]]> = [
  ["新年", ["新年", "春节", "元旦", "跨年", "过年", "贺岁", "新春", "烟花", "喜庆"]],
  ["圣诞节", ["圣诞节", "圣诞", "雪花", "雪人", "雪景", "姜饼", "平安夜"]],
  ["万圣节", ["万圣节", "万圣", "南瓜", "女巫", "蝙蝠", "城堡", "幽灵"]],
  ["生日", ["生日", "庆生", "气球", "彩带"]],
  ["婚礼花墙", ["婚礼", "花墙", "花环", "婚庆"]],
  ["日常", ["日常", "热带", "绿叶", "星星", "月亮", "星空", "简约", "通用"]],
];

export function extractAndSearch(
  text: string,
  prev: { theme: string | null; priceMax: number | null; excludeIds: string[]; lastCandidates: CandidateItem[] }
) {
  const clean = text.trim();
  const detectedTheme = THEME_MAP.find(([, kws]) => kws.some((k) => clean.includes(k)))?.[0] ?? null;
  const priceMatch =
    clean.match(/(\d+(?:\.\d+)?)\s*(?:元|块|快|园|rmb|¥|￥|块钱|快钱)/i) ||
    clean.match(/(?:不超过|不超|低于|最多|预算|小于|低于|控制在)\s*(\d+(?:\.\d+)?)/) ||
    clean.match(/(\d+(?:\.\d+)?)\s*(?:以内|以下|之内|的以下|内|左右)/);
  const explicitMax = priceMatch ? Number(priceMatch[1]) : null;
  const wantsCheaper = /(太贵|更便宜|便宜点|便宜些|再便宜|低价)/.test(clean);
  const isReject = /(不是|不要|换一批|换个|不喜欢|不合适|重新找)/.test(clean);

  const theme = detectedTheme ?? ((wantsCheaper || isReject || explicitMax !== null) ? prev.theme : null);
  let priceMax = explicitMax ?? prev.priceMax;
  if (wantsCheaper && prev.lastCandidates.length > 0) {
    const curMax = Math.max(...prev.lastCandidates.map((c) => c.price_yuan));
    const curMin = Math.min(...prev.lastCandidates.map((c) => c.price_yuan));
    priceMax = Math.max(15, curMax > curMin ? curMax - 1 : curMin - 3);
  }
  const excludeIds =
    detectedTheme && detectedTheme !== prev.theme
      ? []
      : isReject && !detectedTheme && explicitMax === null && !wantsCheaper
      ? [...prev.excludeIds, ...prev.lastCandidates.map((c) => c.id)]
      : prev.excludeIds;

  const color = clean.includes("红") ? "红色" : clean.includes("黑金") || clean.includes("金") ? "金色" : clean.includes("蓝") ? "蓝色" : null;
  const scene = ["拍照", "雪景", "派对", "背景布"].filter((k) => clean.includes(k));
  const fields: Array<[string, string]> = [];
  if (theme) fields.push(["主题", theme]);
  if (scene.length) fields.push(["场景", scene.join("/")]);
  if (priceMax !== null) fields.push(["价格上限", `≤ ¥${priceMax}`]);
  if (color) fields.push(["颜色", color]);

  if (!theme) {
    return {
      text: `没找到对应主题的候选商品（当前支持：${SUPPORTED_THEMES.join("、")}）。请换个主题重搜，不会拿其他主题凑数。`,
      candidates: [] as CandidateItem[],
      fields,
      theme: null,
      priceMax,
      excludeIds: [],
    };
  }

  const hits = PLACEHOLDER_CANDIDATES.filter((c) => {
    if (c.theme !== theme) return false;
    if (excludeIds.includes(c.id)) return false;
    if (priceMax !== null && c.price_yuan > priceMax) return false;
    return true;
  })
    .map((c) => ({
      ...c,
      match_reason: [`主题匹配「${theme}」`, priceMax !== null ? `¥${c.price_yuan} ≤ ¥${priceMax}` : null]
        .filter(Boolean)
        .join(" · "),
    }))
    .sort((a, b) => (wantsCheaper ? a.price_yuan - b.price_yuan : b.price_yuan - a.price_yuan));

  return {
    text: hits.length
      ? `按「主题：${theme}${priceMax !== null ? `，≤ ¥${priceMax}` : ""}」找到 ${hits.length} 款同主题候选：`
      : `主题「${theme}」下暂无符合当前条件的商品，可放宽预算或换个主题。`,
    candidates: hits,
    fields,
    theme,
    priceMax,
    excludeIds,
  };
}
