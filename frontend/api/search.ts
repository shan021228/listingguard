declare const process: { env: Record<string, string | undefined> };

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
}

interface TavilyResponse {
  results?: TavilyResult[];
  images?: Array<string | { url?: string; description?: string }>;
}

const THEME_EN: Record<string, string> = {
  新年: "new year happy new year",
  圣诞节: "christmas xmas",
  万圣节: "halloween",
  生日: "happy birthday",
  婚礼花墙: "wedding floral",
  日常: "photography",
};

const COLOR_EN: Record<string, string> = {
  红色: "red",
  金色: "black gold",
  蓝色: "blue",
};

function parsePriceYuan(text: string): number | null {
  const usd = text.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
  if (usd) return Math.round(Number(usd[1]) * 7.2);
  const cny = text.match(/(?:¥|￥|RMB)\s*(\d+(?:\.\d{1,2})?)/i);
  if (cny) return Math.round(Number(cny[1]));
  return null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ mode: "fallback", reason: "Method not allowed", results: [] });
  }

  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return res.status(200).json({
      mode: "fallback",
      reason: "未在 Vercel 环境变量中配置 TAVILY_API_KEY，已回退演示候选池。",
      results: [],
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const rawQuery = String(body.query || "").trim();
    const theme = body.theme ? String(body.theme) : null;
    const color = body.color ? String(body.color) : null;
    const priceMax = typeof body.priceMax === "number" ? body.priceMax : null;

    const terms = [
      theme && THEME_EN[theme] ? THEME_EN[theme] : rawQuery,
      color && COLOR_EN[color] ? COLOR_EN[color] : "",
      "backdrop background",
    ]
      .filter(Boolean)
      .join(" ");

    const tavilyRes = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: terms,
        search_depth: "basic",
        include_images: true,
        max_results: 8,
        include_domains: ["us.shein.com", "shein.com", "m.shein.com"],
      }),
    });

    if (!tavilyRes.ok) {
      return res.status(200).json({
        mode: "fallback",
        reason: `Tavily 接口返回 ${tavilyRes.status}，已回退演示候选池。`,
        results: [],
      });
    }

    const data = (await tavilyRes.json()) as TavilyResponse;
    const images = (data.images || [])
      .map((img) => (typeof img === "string" ? img : img?.url || ""))
      .filter((u) => /^https?:\/\//i.test(u));

    const results = (data.results || []).slice(0, 6).map((item, idx) => {
      const title = (item.title || "SHEIN 背景布候选").replace(/\s*\|\s*SHEIN.*$/i, "").trim();
      const snippet = (item.content || "").trim();
      const price = parsePriceYuan(`${title} ${snippet}`);
      return {
        id: `WEB-SHEIN-${idx + 1}`,
        title: title.slice(0, 48),
        theme: theme || "联网",
        tags: [],
        price_yuan: price ?? (priceMax ? Math.min(priceMax, 28) : 28),
        price_estimated: price === null,
        image_file: "",
        image_url: images[idx] || "",
        url: item.url || "",
        source: "SHEIN · 联网搜索",
        is_live: true,
        match_reason: snippet ? snippet.slice(0, 46) : "来自搜索引擎公开收录的 SHEIN 商品页",
      };
    });

    if (results.length === 0) {
      return res.status(200).json({
        mode: "fallback",
        reason: "未在 SHEIN 公开索引中找到匹配商品，已回退演示候选池。",
        results: [],
      });
    }

    return res.status(200).json({
      mode: "live",
      query: terms,
      results,
    });
  } catch (err: any) {
    return res.status(200).json({
      mode: "fallback",
      reason: `联网搜索异常，已回退演示候选池。`,
      results: [],
    });
  }
}
