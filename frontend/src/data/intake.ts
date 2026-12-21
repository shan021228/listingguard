export interface CandidateItem {
  id: string;
  title: string;
  theme: string;
  colors: string[];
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
  // 新年（8 款，覆盖红/黑金/金/蓝/白等色系与 19–39 元价带）
  { id: "CAND-NY1", title: "新年烟花拍照背景布", theme: "新年", colors: ["黑金", "金色"], tags: ["新年", "跨年", "烟花", "拍照", "背景布"], price_yuan: 28, image_file: "E33_新年烟花.jpg", source: "演示候选数据" },
  { id: "CAND-NY2", title: "黑金跨年派对背景布", theme: "新年", colors: ["黑金", "金色"], tags: ["新年", "跨年", "元旦", "派对", "拍照", "背景布"], price_yuan: 26, image_file: "DEMO_NY_黑金跨年.jpg", source: "演示候选数据" },
  { id: "CAND-NY3", title: "红格纹新春喜庆背景布", theme: "新年", colors: ["红色"], tags: ["新年", "春节", "过年", "红色", "喜庆", "拍照", "背景布"], price_yuan: 24, image_file: "E18_红格纹圣诞.jpg", source: "演示候选数据" },
  { id: "CAND-NY4", title: "中国红新年氛围背景布", theme: "新年", colors: ["红色", "金色"], tags: ["新年", "春节", "过年", "红色", "贺岁", "拍照", "背景布"], price_yuan: 27, image_file: "E45_圣诞格纹.jpg", source: "演示候选数据" },
  { id: "CAND-NY5", title: "红金贺岁烟花装饰背景布", theme: "新年", colors: ["红色", "金色"], tags: ["新年", "春节", "过年", "红色", "烟花", "背景布"], price_yuan: 29, image_file: "E33_新年烟花.jpg", source: "演示候选数据" },
  { id: "CAND-NY6", title: "星光璀璨跨年倒计时背景布", theme: "新年", colors: ["蓝色", "金色"], tags: ["新年", "跨年", "星空", "拍照", "背景布"], price_yuan: 25, image_file: "E19_星空银河.jpg", source: "演示候选数据" },
  { id: "CAND-NY7", title: "金色气球元旦派对背景布", theme: "新年", colors: ["金色", "黑金"], tags: ["新年", "元旦", "跨年", "气球", "派对", "背景布"], price_yuan: 22, image_file: "DEMO_NY_黑金跨年.jpg", source: "演示候选数据" },
  { id: "CAND-NY8", title: "新春彩带迎新聚会背景布", theme: "新年", colors: ["红色", "粉色"], tags: ["新年", "春节", "过年", "彩带", "派对", "背景布"], price_yuan: 32, image_file: "E28_生日气球彩带.jpg", source: "演示候选数据" },

  // 圣诞节（8 款）
  { id: "CAND-XM1", title: "圣诞树雪花背景布", theme: "圣诞节", colors: ["蓝色", "白色"], tags: ["圣诞节", "圣诞", "雪花", "雪景", "拍照", "背景布"], price_yuan: 32, image_file: "E06_圣诞树雪花.jpg", source: "演示候选数据" },
  { id: "CAND-XM2", title: "姜饼屋圣诞背景布", theme: "圣诞节", colors: ["红色", "金色"], tags: ["圣诞节", "圣诞", "姜饼", "拍照", "背景布"], price_yuan: 26, image_file: "E15_姜饼屋.jpg", source: "演示候选数据" },
  { id: "CAND-XM3", title: "圣诞雪人雪景背景布", theme: "圣诞节", colors: ["白色", "蓝色"], tags: ["圣诞节", "圣诞", "雪人", "雪景", "拍照", "背景布"], price_yuan: 29, image_file: "E26_圣诞雪人.jpg", source: "演示候选数据" },
  { id: "CAND-XM4", title: "红格纹圣诞壁炉背景布", theme: "圣诞节", colors: ["红色", "绿色"], tags: ["圣诞节", "圣诞", "红色", "格纹", "拍照", "背景布"], price_yuan: 25, image_file: "E18_红格纹圣诞.jpg", source: "演示候选数据" },
  { id: "CAND-XM5", title: "冬日雪景小屋背景布", theme: "圣诞节", colors: ["白色", "蓝色", "红色"], tags: ["圣诞节", "圣诞", "雪景", "小屋", "拍照", "背景布"], price_yuan: 28, image_file: "E08_雪景小屋.jpg", source: "演示候选数据" },
  { id: "CAND-XM6", title: "圣诞森林雪景背景布", theme: "圣诞节", colors: ["白色", "绿色"], tags: ["圣诞节", "圣诞", "雪景", "森林", "背景布"], price_yuan: 27, image_file: "E44_圣诞雪景.jpg", source: "演示候选数据" },
  { id: "CAND-XM7", title: "经典圣诞格纹背景布", theme: "圣诞节", colors: ["红色", "绿色"], tags: ["圣诞节", "圣诞", "格纹", "红色", "背景布"], price_yuan: 23, image_file: "E45_圣诞格纹.jpg", source: "演示候选数据" },
  { id: "CAND-XM8", title: "北欧圣诞树装饰背景布", theme: "圣诞节", colors: ["绿色", "金色"], tags: ["圣诞节", "圣诞", "圣诞树", "拍照", "背景布"], price_yuan: 30, image_file: "E46_圣诞树通用.jpg", source: "演示候选数据" },

  // 万圣节（8 款）
  { id: "CAND-HW1", title: "南瓜蜘蛛网背景布", theme: "万圣节", colors: ["橙色", "黑金"], tags: ["万圣节", "南瓜", "蜘蛛网", "拍照", "背景布"], price_yuan: 28, image_file: "E01_南瓜蜘蛛网.jpg", source: "演示候选数据" },
  { id: "CAND-HW2", title: "万圣城堡蝙蝠背景布", theme: "万圣节", colors: ["黑金", "橙色"], tags: ["万圣节", "城堡", "蝙蝠", "南瓜", "背景布"], price_yuan: 21, image_file: "E10_蝙蝠城堡.jpg", source: "演示候选数据" },
  { id: "CAND-HW3", title: "幽灵南瓜派对背景布", theme: "万圣节", colors: ["橙色", "白色"], tags: ["万圣节", "幽灵", "南瓜", "派对", "背景布"], price_yuan: 25, image_file: "E27_幽灵南瓜.jpg", source: "演示候选数据" },
  { id: "CAND-HW4", title: "墓地月亮万圣背景布", theme: "万圣节", colors: ["蓝色", "橙色"], tags: ["万圣节", "月亮", "南瓜", "背景布"], price_yuan: 26, image_file: "E03_墓地月亮.jpg", source: "演示候选数据" },
  { id: "CAND-HW5", title: "南瓜灯串暖光背景布", theme: "万圣节", colors: ["橙色", "黑金"], tags: ["万圣节", "南瓜", "灯串", "背景布"], price_yuan: 24, image_file: "E20_南瓜灯串.jpg", source: "演示候选数据" },
  { id: "CAND-HW6", title: "秋叶南瓜丰收背景布", theme: "万圣节", colors: ["橙色", "红色"], tags: ["万圣节", "枫叶", "南瓜", "背景布"], price_yuan: 22, image_file: "E32_枫叶南瓜.jpg", source: "演示候选数据" },
  { id: "CAND-HW7", title: "暗黑玫瑰万圣背景布", theme: "万圣节", colors: ["红色", "黑金"], tags: ["万圣节", "玫瑰", "派对", "背景布"], price_yuan: 29, image_file: "E16_骷髅玫瑰.jpg", source: "演示候选数据" },
  { id: "CAND-HW8", title: "经典南瓜通用背景布", theme: "万圣节", colors: ["橙色"], tags: ["万圣节", "南瓜", "通用", "背景布"], price_yuan: 23, image_file: "E49_南瓜通用.jpg", source: "演示候选数据" },

  // 生日（8 款）
  { id: "CAND-BD1", title: "粉色生日气球背景布", theme: "生日", colors: ["粉色", "白色"], tags: ["生日", "庆生", "气球", "粉色", "派对", "背景布"], price_yuan: 24, image_file: "E05_生日气球.jpg", source: "演示候选数据" },
  { id: "CAND-BD2", title: "彩带气球生日背景布", theme: "生日", colors: ["粉色", "金色"], tags: ["生日", "庆生", "气球", "彩带", "派对", "背景布"], price_yuan: 27, image_file: "E28_生日气球彩带.jpg", source: "演示候选数据" },
  { id: "CAND-BD3", title: "婴儿周岁气球背景布", theme: "生日", colors: ["白色", "金色"], tags: ["生日", "婴儿", "气球", "派对", "背景布"], price_yuan: 25, image_file: "E11_婴儿派对.jpg", source: "演示候选数据" },
  { id: "CAND-BD4", title: "通用简约生日背景布", theme: "生日", colors: ["金色", "白色"], tags: ["生日", "庆生", "简约", "派对", "背景布"], price_yuan: 22, image_file: "E43_生日通用.jpg", source: "演示候选数据" },
  { id: "CAND-BD5", title: "黑金轻奢生日背景布", theme: "生日", colors: ["黑金", "金色"], tags: ["生日", "黑金", "派对", "背景布"], price_yuan: 29, image_file: "DEMO_NY_黑金跨年.jpg", source: "演示候选数据" },
  { id: "CAND-BD6", title: "星空梦幻生日背景布", theme: "生日", colors: ["蓝色"], tags: ["生日", "星空", "蓝色", "派对", "背景布"], price_yuan: 26, image_file: "E19_星空银河.jpg", source: "演示候选数据" },
  { id: "CAND-BD7", title: "星星月亮儿童生日背景布", theme: "生日", colors: ["金色", "白色"], tags: ["生日", "星星", "月亮", "派对", "背景布"], price_yuan: 23, image_file: "E30_星星月亮.jpg", source: "演示候选数据" },
  { id: "CAND-BD8", title: "春日彩蛋主题派对背景布", theme: "生日", colors: ["粉色", "绿色"], tags: ["生日", "彩蛋", "派对", "背景布"], price_yuan: 28, image_file: "E31_复活节彩蛋.jpg", source: "演示候选数据" },

  // 婚礼花墙（8 款）
  { id: "CAND-WD1", title: "粉色玫瑰婚礼花墙背景布", theme: "婚礼花墙", colors: ["粉色", "白色"], tags: ["婚礼", "花墙", "婚庆", "粉色", "拍照", "背景布"], price_yuan: 34, image_file: "E09_婚礼花墙.jpg", source: "演示候选数据" },
  { id: "CAND-WD2", title: "浪漫花环婚礼背景布", theme: "婚礼花墙", colors: ["白色", "粉色"], tags: ["婚礼", "花环", "花墙", "婚庆", "背景布"], price_yuan: 32, image_file: "E29_婚礼花环.jpg", source: "演示候选数据" },
  { id: "CAND-WD3", title: "法式白花婚礼花墙背景布", theme: "婚礼花墙", colors: ["白色"], tags: ["婚礼", "花墙", "白色", "婚庆", "背景布"], price_yuan: 29, image_file: "E47_婚礼花墙通用.jpg", source: "演示候选数据" },
  { id: "CAND-WD4", title: "森系绿植婚礼背景布", theme: "婚礼花墙", colors: ["绿色", "白色"], tags: ["婚礼", "绿叶", "森系", "婚庆", "背景布"], price_yuan: 28, image_file: "E17_热带绿叶.jpg", source: "演示候选数据" },
  { id: "CAND-WD5", title: "复古玫瑰花墙背景布", theme: "婚礼花墙", colors: ["红色", "黑金"], tags: ["婚礼", "玫瑰", "红色", "花墙", "背景布"], price_yuan: 35, image_file: "E16_骷髅玫瑰.jpg", source: "演示候选数据" },
  { id: "CAND-WD6", title: "户外花园婚庆背景布", theme: "婚礼花墙", colors: ["绿色"], tags: ["婚礼", "花园", "绿叶", "婚庆", "背景布"], price_yuan: 27, image_file: "E50_热带植物.jpg", source: "演示候选数据" },
  { id: "CAND-WD7", title: "星光晚宴婚礼背景布", theme: "婚礼花墙", colors: ["蓝色", "金色"], tags: ["婚礼", "星光", "晚宴", "背景布"], price_yuan: 31, image_file: "E19_星空银河.jpg", source: "演示候选数据" },
  { id: "CAND-WD8", title: "香槟金轻奢迎宾背景布", theme: "婚礼花墙", colors: ["金色", "黑金"], tags: ["婚礼", "香槟金", "迎宾", "背景布"], price_yuan: 30, image_file: "E33_新年烟花.jpg", source: "演示候选数据" },

  // 日常（8 款）
  { id: "CAND-DL1", title: "热带绿叶简约背景布", theme: "日常", colors: ["绿色"], tags: ["日常", "热带", "绿叶", "简约", "背景布"], price_yuan: 22, image_file: "E17_热带绿叶.jpg", source: "演示候选数据" },
  { id: "CAND-DL2", title: "星星月亮日常背景布", theme: "日常", colors: ["白色", "金色"], tags: ["日常", "星星", "月亮", "简约", "背景布"], price_yuan: 25, image_file: "E30_星星月亮.jpg", source: "演示候选数据" },
  { id: "CAND-DL3", title: "蓝色星空银河背景布", theme: "日常", colors: ["蓝色"], tags: ["日常", "星空", "蓝色", "银河", "背景布"], price_yuan: 24, image_file: "E19_星空银河.jpg", source: "演示候选数据" },
  { id: "CAND-DL4", title: "北欧植物日常摄影背景布", theme: "日常", colors: ["绿色", "白色"], tags: ["日常", "植物", "拍照", "简约", "背景布"], price_yuan: 21, image_file: "E50_热带植物.jpg", source: "演示候选数据" },
  { id: "CAND-DL5", title: "秋日枫叶日常装饰背景布", theme: "日常", colors: ["橙色", "红色"], tags: ["日常", "枫叶", "秋日", "背景布"], price_yuan: 23, image_file: "E32_枫叶南瓜.jpg", source: "演示候选数据" },
  { id: "CAND-DL6", title: "温馨雪景日常挂布背景布", theme: "日常", colors: ["白色", "蓝色"], tags: ["日常", "雪景", "挂布", "背景布"], price_yuan: 26, image_file: "E25_低分辨率雪花.jpg", source: "演示候选数据" },
  { id: "CAND-DL7", title: "粉色气球日常打卡背景布", theme: "日常", colors: ["粉色", "白色"], tags: ["日常", "粉色", "气球", "拍照", "背景布"], price_yuan: 24, image_file: "E05_生日气球.jpg", source: "演示候选数据" },
  { id: "CAND-DL8", title: "黑金派对日常装饰背景布", theme: "日常", colors: ["黑金", "金色"], tags: ["日常", "黑金", "装饰", "背景布"], price_yuan: 27, image_file: "E33_新年烟花.jpg", source: "演示候选数据" },
];

const THEME_MAP: Array<[string, string[]]> = [
  ["新年", ["新年", "春节", "元旦", "跨年", "过年", "贺岁", "新春", "烟花", "喜庆"]],
  ["圣诞节", ["圣诞节", "圣诞", "雪花", "雪人", "雪景", "姜饼", "平安夜"]],
  ["万圣节", ["万圣节", "万圣", "南瓜", "女巫", "蝙蝠", "城堡", "幽灵"]],
  ["生日", ["生日", "庆生", "气球", "彩带"]],
  ["婚礼花墙", ["婚礼", "花墙", "花环", "婚庆"]],
  ["日常", ["日常", "热带", "绿叶", "星星", "月亮", "星空", "简约", "通用"]],
];

const COLOR_MAP: Array<[string, string[]]> = [
  ["黑金", ["黑金"]],
  ["红色", ["红色", "红", "中国红", "大红"]],
  ["金色", ["金色", "金", "香槟金"]],
  ["蓝色", ["蓝色", "蓝"]],
  ["白色", ["白色", "白"]],
  ["粉色", ["粉色", "粉"]],
  ["绿色", ["绿色", "绿"]],
  ["橙色", ["橙色", "橙", "橘"]],
];

export function extractAndSearch(
  text: string,
  prev: { theme: string | null; priceMax: number | null; excludeIds: string[]; lastCandidates: CandidateItem[] }
) {
  const clean = text.trim();
  const detectedTheme = THEME_MAP.find(([, kws]) => kws.some((k) => clean.includes(k)))?.[0] ?? null;
  const priceMatch =
    clean.match(/(\d+(?:\.\d+)?)\s*(?:元|块|快|园|rmb|¥|￥|块钱|快钱)/i) ||
    clean.match(/(?:不超过|不超|低于|最多|预算|小于|控制在)\s*(\d+(?:\.\d+)?)/) ||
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

  const color = COLOR_MAP.find(([, kws]) => kws.some((k) => clean.includes(k)))?.[0] ?? null;
  const scene = ["拍照", "雪景", "派对", "背景布"].filter((k) => clean.includes(k));
  const fields: Array<[string, string]> = [];
  if (theme) fields.push(["主题", theme]);
  if (color) fields.push(["颜色", color]);
  if (scene.length) fields.push(["场景", scene.join("/")]);
  if (priceMax !== null) fields.push(["价格上限", `≤ ¥${priceMax}`]);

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

  // Strictly match ALL extracted fields: theme + color + priceMax
  const hits = PLACEHOLDER_CANDIDATES.filter((c) => {
    if (c.theme !== theme) return false;
    if (excludeIds.includes(c.id)) return false;
    if (color && !c.colors.includes(color)) return false;
    if (priceMax !== null && c.price_yuan > priceMax) return false;
    return true;
  })
    .map((c) => ({
      ...c,
      match_reason: [
        `主题匹配「${theme}」`,
        color ? `颜色「${color}」` : null,
        priceMax !== null ? `¥${c.price_yuan} ≤ ¥${priceMax}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }))
    .sort((a, b) => a.price_yuan - b.price_yuan);

  if (hits.length === 0) {
    const cond = [theme, color, priceMax !== null ? `≤ ¥${priceMax}` : null].filter(Boolean).join(" · ");
    return {
      text: `没找到同时满足「${cond}」的候选商品（演示候选池严格匹配所有提取字段，不会用无关款式凑数）。`,
      candidates: [] as CandidateItem[],
      fields,
      theme,
      priceMax,
      excludeIds,
    };
  }

  const condLabel = [theme, color, priceMax !== null ? `≤ ¥${priceMax}` : null].filter(Boolean).join(" · ");
  return {
    text: `按「${condLabel}」严格匹配到 ${hits.length} 款候选（演示模拟）：`,
    candidates: hits,
    fields,
    theme,
    priceMax,
    excludeIds,
  };
}
