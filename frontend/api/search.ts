declare const process: { env: Record<string, string | undefined> };

interface SerperShoppingItem {
  title?: string;
  source?: string;
  link?: string;
  price?: string;
  extracted_price?: number;
  imageUrl?: string;
  rating?: number;
  ratingCount?: number;
  delivery?: string;
}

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
  新年: "happy new year party",
  圣诞节: "christmas party",
  万圣节: "halloween party",
  生日: "happy birthday party",
  婚礼花墙: "wedding floral",
  日常: "photography",
};

const THEME_MUST_MATCH: Record<string, RegExp> = {
  新年: /new\s*year|nye|2025|2026|2027|countdown|firework|champagne|chinese\s*new|lunar/i,
  圣诞节: /christmas|xmas|santa|snowman|snow|gingerbread|reindeer|holiday/i,
  万圣节: /halloween|pumpkin|witch|ghost|bat|spooky|haunted|skull/i,
  生日: /birthday|bday|balloon|happy\s*b/i,
  婚礼花墙: /wedding|floral|flower|rose|bridal/i,
};

const DIGITAL_NOISE = /\b(digital|instant\s*download|png|jpg|jpeg|overlay|old\s*master|photoshop|bundle|pack\s+of\s+\d+\s+backgrounds?)\b/i;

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

function parseSerperPriceYuan(item: SerperShoppingItem): number | null {
  if (typeof item.extracted_price === "number" && item.extracted_price > 0) {
    const raw = (item.price || "").trim();
    if (raw.includes("¥") || raw.includes("￥")) return Math.round(item.extracted_price);
    return Math.round(item.extracted_price * 7.2);
  }
  return item.price ? parsePriceYuan(item.price) : null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ mode: "fallback", reason: "Method not allowed", results: [] });
  }

  const serperKey = process.env.SERPER_API_KEY;
  const tavilyKey = process.env.TAVILY_API_KEY;

  if (!serperKey && !tavilyKey) {
    return res.status(200).json({
      mode: "fallback",
      reason: "未在 Vercel 环境变量中配置 SERPER_API_KEY 或 TAVILY_API_KEY，已回退演示候选池。",
      results: [],
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const rawQuery = String(body.query || "").trim();
    const theme = body.theme ? String(body.theme) : null;
    const color = body.color ? String(body.color) : null;
    const priceMax = typeof body.priceMax === "number" ? body.priceMax : null;

    const baseTerms = [
      theme && THEME_EN[theme] ? THEME_EN[theme] : rawQuery,
      color && COLOR_EN[color] ? COLOR_EN[color] : "",
      "backdrop",
    ]
      .filter(Boolean)
      .join(" ");

    // ---------- Tier 1: Serper.dev Google Shopping (real structured prices!) ----------
    if (serperKey) {
      const queries = [`SHEIN ${baseTerms}`, baseTerms];
      for (const q of queries) {
        const sr = await fetch("https://google.serper.dev/shopping", {
          method: "POST",
          headers: {
            "X-API-KEY": serperKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ q, gl: "us", hl: "en", num: 20 }),
        });
        if (!sr.ok) continue;

        const data = (await sr.json()) as { shopping?: SerperShoppingItem[] };
        const items = (data.shopping || [])
          .map((item, idx) => {
            const yuan = parseSerperPriceYuan(item);
            const merchant = (item.source || "Google Shopping").trim();
            const isShein = /shein/i.test(merchant) || /shein/i.test(item.link || "");
            const metaParts = [
              yuan !== null && priceMax !== null ? `¥${yuan} ≤ ¥${priceMax}` : null,
              item.price ? `原价 ${item.price}` : null,
              item.rating ? `评分 ${item.rating}` : null,
            ].filter(Boolean);
            return {
              id: `SHOP-${isShein ? "SH" : "GS"}-${idx + 1}`,
              title: (item.title || "背景布候选").trim().slice(0, 52),
              theme: theme || "联网",
              tags: [],
              price_yuan: yuan ?? 0,
              price_estimated: yuan === null,
              image_file: "",
              image_url: item.imageUrl || "",
              url: item.link || "",
              source: isShein ? "SHEIN · 实时比价" : `${merchant} · 实时比价`,
              is_live: true,
              is_shein: isShein,
              match_reason: metaParts.join(" · ") || "来自 Google Shopping 实时商品库",
            };
          })
          .filter((it) => it.image_url && it.url)
          .filter((it) => !DIGITAL_NOISE.test(it.title))
          .filter((it) => {
            if (theme && THEME_MUST_MATCH[theme]) {
              return THEME_MUST_MATCH[theme].test(it.title);
            }
            return true;
          })
          .filter((it) => {
            if (priceMax === null) return true;
            return !it.price_estimated && it.price_yuan <= priceMax;
          })
          // Prefer SHEIN listings first, then sort by price ascending
          .sort((a, b) => Number(b.is_shein) - Number(a.is_shein) || a.price_yuan - b.price_yuan)
          .slice(0, 6);

        if (items.length > 0) {
          return res.status(200).json({
            mode: "live",
            provider: "serper",
            query: q,
            priceMax,
            results: items,
          });
        }
      }

      // If Serper is configured and returned 0 matching physical items in budget,
      // do NOT silently fall through to unpriced Tavily web pages ("待核价").
      return res.status(200).json({
        mode: "fallback",
        reason: priceMax !== null
          ? `Google Shopping 实时比价暂未找到 ≤ ¥${priceMax} 的「${theme || "该主题"}」实物背景布（海外实物通常 ¥35+），已回退对题演示候选池。`
          : `Google Shopping 实时比价暂未找到匹配的「${theme || "该主题"}」实物背景布，已回退演示候选池。`,
        results: [],
      });
    }

    // ---------- Tier 2: Tavily web search fallback ----------
    if (tavilyKey) {
      const tavilyRes = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: tavilyKey,
          query: `${baseTerms} background`,
          search_depth: "basic",
          include_images: true,
          max_results: 12,
          include_domains: ["us.shein.com", "shein.com", "m.shein.com"],
        }),
      });

      if (tavilyRes.ok) {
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

        const withinBudget = priceMax !== null
          ? rawItems.filter((it) => !it.price_estimated && it.price_yuan <= priceMax)
          : rawItems;
        const unknownPrice = priceMax !== null
          ? rawItems.filter((it) => it.price_estimated)
          : [];
        const merged = withinBudget.length > 0 ? [...withinBudget, ...unknownPrice] : unknownPrice;
        const withRealImg = merged.filter((it) => it.image_url);
        const results = (withRealImg.length > 0 ? withRealImg : merged).slice(0, 6);

        if (results.length > 0) {
          return res.status(200).json({
            mode: "live",
            provider: "tavily",
            query: baseTerms,
            priceMax,
            results,
          });
        }
      }
    }

    return res.status(200).json({
      mode: "fallback",
      reason: priceMax !== null
        ? `未找到 ≤ ¥${priceMax} 的实时联网匹配商品，已回退演示候选池。`
        : "未找到实时联网匹配商品，已回退演示候选池。",
      results: [],
    });
  } catch {
    return res.status(200).json({
      mode: "fallback",
      reason: "联网搜索异常，已回退演示候选池。",
      results: [],
    });
  }
}
