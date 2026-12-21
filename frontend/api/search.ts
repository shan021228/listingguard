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

function cleanTitleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const seg = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
    const noHtml = seg
      .replace(/\.html?$/i, "")
      .replace(/-p-\d+.*$/i, "")
      .replace(/["'“”]+/g, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (noHtml.length >= 4 && !/^https?$/i.test(noHtml)) {
      return noHtml.slice(0, 48);
    }
  } catch {
    // ignore
  }
  return "SHEIN 背景布候选";
}

function sanitizeTitle(rawTitle: string | undefined, url: string): string {
  let decoded = (rawTitle || "").trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // ignore malformed URI sequence
  }
  const t = decoded
    .replace(/\s*\|\s*SHEIN.*$/i, "")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .trim();
  if (!t || /^https?:\/\//i.test(t) || /^welcome to shein$/i.test(t) || t.length < 4) {
    return cleanTitleFromUrl(url);
  }
  return t.slice(0, 48);
}

function sanitizeSnippet(raw: string | undefined): string {
  const s = (raw || "")
    .replace(/\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#+/g, " ")
    .replace(/Product list Image \d+:?/gi, "")
    .replace(/Women's & Men's Clothing, Shop Online Fashion.*$/gi, "")
    .replace(/Just watched\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length < 6) return "SHEIN 公开收录商品页，价格需点击原页确认";
  return s.slice(0, 56);
}

function parsePriceYuan(text: string): number | null {
  const usd = text.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
  if (usd) {
    const val = Math.round(Number(usd[1]) * 7.2);
    return val > 0 && val < 5000 ? val : null;
  }
  const cny = text.match(/(?:¥|￥|RMB)\s*(\d+(?:\.\d{1,2})?)/i);
  if (cny) {
    const val = Math.round(Number(cny[1]));
    return val > 0 && val < 5000 ? val : null;
  }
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
        max_results: 12,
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

    const seen = new Set<string>();
    const rawItems = (data.results || [])
      .filter((item) => {
        const u = (item.url || "").trim();
        if (!u || seen.has(u)) return false;
        seen.add(u);
        return true;
      })
      .map((item, idx) => {
        const url = item.url || "";
        const title = sanitizeTitle(item.title, url);
        const snippet = sanitizeSnippet(item.content);
        const price = parsePriceYuan(`${item.title || ""} ${item.content || ""}`);
        return {
          id: `WEB-SHEIN-${idx + 1}`,
          title,
          theme: theme || "联网",
          tags: [],
          price_yuan: price ?? 0,
          price_estimated: price === null,
          image_file: "",
          image_url: images[idx] || "",
          url,
          source: "SHEIN · 联网搜索",
          is_live: true,
          match_reason: priceMax !== null && price !== null
            ? `¥${price} ≤ ¥${priceMax} · ${snippet}`
            : snippet,
        };
      });

    // Strict price filtering when user specified priceMax
    const withinBudget = priceMax !== null
      ? rawItems.filter((it) => !it.price_estimated && it.price_yuan <= priceMax)
      : rawItems;
    const unknownPrice = priceMax !== null
      ? rawItems.filter((it) => it.price_estimated)
      : [];
    const merged = withinBudget.length > 0 ? [...withinBudget, ...unknownPrice] : unknownPrice;
    const withRealImg = merged.filter((it) => it.image_url);
    const results = (withRealImg.length > 0 ? withRealImg : merged).slice(0, 6);

    if (results.length === 0) {
      return res.status(200).json({
        mode: "fallback",
        reason: priceMax !== null
          ? `未在 SHEIN 公开索引中找到 ≤ ¥${priceMax} 的匹配商品，已回退演示候选池。`
          : "未在 SHEIN 公开索引中找到匹配商品，已回退演示候选池。",
        results: [],
      });
    }

    return res.status(200).json({
      mode: "live",
      query: terms,
      priceMax,
      results: results.map((r) => ({
        ...r,
        price_yuan: r.price_estimated ? (priceMax ?? 0) : r.price_yuan,
      })),
    });
  } catch (err: any) {
    return res.status(200).json({
      mode: "fallback",
      reason: `联网搜索异常，已回退演示候选池。`,
      results: [],
    });
  }
}
