// Shadow Movie X Games API - https://an1.com/ ONLY (/search, /info, /dl)

const CREATOR = "👨‍💻 SHADOW MOVIE X MAIN OWNER 👨‍💻";
const AN1_ORIGIN = "https://an1.com";
const CACHE_TTL_SEC = 900;

const AN1_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: `${AN1_ORIGIN}/`,
};

const IGNORED_SLUGS = new Set([
  "faq",
  "dmca",
  "privacy-policy",
  "privacy",
  "terms",
  "terms-of-use",
  "contact",
  "about",
  "index",
]);

function jsonRes(payload, status = 200, cacheStatus = "MISS") {
  return new Response(
    JSON.stringify(
      {
        creator: CREATOR,
        ...payload,
      },
      null,
      2
    ),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Cache-Control": `public, max-age=${CACHE_TTL_SEC}`,
        "X-Cache": cacheStatus,
      },
    }
  );
}

function decodeHtml(str = "") {
  return String(str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\\u002F/gi, "/")
    .replace(/\\\//g, "/");
}

function stripTags(html = "") {
  return decodeHtml(String(html || ""))
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isAn1Url(raw = "") {
  try {
    const u = new URL(String(raw || "").trim(), AN1_ORIGIN);
    const h = u.hostname.toLowerCase();
    return (
      (u.protocol === "https:" || u.protocol === "http:") &&
      (h === "an1.com" || h.endsWith(".an1.com"))
    );
  } catch (_) {
    return false;
  }
}

function toAn1Url(raw = "") {
  if (!raw) return null;
  const clean = decodeHtml(String(raw).trim());
  if (clean.startsWith("//")) return `https:${clean}`;
  try {
    const full = new URL(clean, AN1_ORIGIN).toString();
    return isAn1Url(full) ? full : null;
  } catch (_) {
    return null;
  }
}

function isGameArticleUrl(pageUrl = "") {
  if (!pageUrl || !isAn1Url(pageUrl)) return false;
  const u = new URL(pageUrl);
  if (!/\.html$/i.test(u.pathname)) return false;
  if (/\/(?:category|tag|page|search|contact|dmca|privacy|terms|faq)\//i.test(u.pathname)) {
    return false;
  }
  const slug = u.pathname.split("/").pop().replace(/\.html$/i, "").toLowerCase();
  if (!slug || IGNORED_SLUGS.has(slug)) return false;
  if (/^(?:faq|dmca|privacy-policy|privacy|terms|contact|about)$/.test(slug)) return false;
  return true;
}

function formatSlugTitle(slug = "") {
  return decodeURIComponent(slug || "")
    .replace(/\.html$/i, "")
    .replace(/^\d+[-_]+/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanGameTitle(rawTitle = "", slug = "") {
  const slugClean = formatSlugTitle(slug);
  let t = stripTags(rawTitle)
    .replace(/^\d+\s+/, "")
    .replace(/^Download\s+/i, "")
    .replace(/\s+APK\s+for\s+android.*$/i, "")
    .replace(/\s*\|\s*AN1.*$/i, "")
    .replace(/\s*-\s*AN1.*$/i, "")
    .trim();

  if (!t || t.toLowerCase() === slug.replace(/-/g, " ").toLowerCase()) {
    return slugClean;
  }
  return t;
}

function isImageOrScreenshotUrl(u = "") {
  return (
    /\/uploads\/(?:posts|screenshots)\//i.test(u) ||
    /\.(?:jpg|jpeg|png|webp|gif)(?:$|\?)/i.test(u)
  );
}

function isChallengeHtml(html = "") {
  return /__cf_chl_|cf-browser-verification|just a moment\.\.\.|checking your browser before accessing/i.test(
    html
  );
}

async function fetchAn1Html(targetUrl, timeoutMs = 8000) {
  const valid = toAn1Url(targetUrl);
  if (!valid) {
    return { ok: false, status: 400, html: "", blocked: false, error: "Invalid an1.com URL" };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(valid, {
      headers: AN1_HEADERS,
      redirect: "follow",
      cf: { cacheTtl: CACHE_TTL_SEC, cacheEverything: true },
      signal: ctrl.signal,
    });
    const html = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        html: "",
        blocked: false,
        error: `an1.com HTTP ${res.status}`,
      };
    }
    if (isChallengeHtml(html)) {
      return {
        ok: false,
        status: 403,
        html: "",
        blocked: true,
        error: "Blocked by Cloudflare challenge on an1.com",
      };
    }
    return { ok: true, status: 200, html, blocked: false, url: valid };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      html: "",
      blocked: false,
      error: err?.message || "Fetch error",
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractImageFromSnippet(snippet = "") {
  const m =
    snippet.match(/<img\b[^>]*\b(?:data-src|src)=["']([^"']+)["'][^>]*>/i) ||
    snippet.match(/data-original=["']([^"']+)["']/i);
  if (!m?.[1]) return null;
  const u = toAn1Url(m[1]);
  if (!u || /logo|icon|favicon|sprite/i.test(u)) return null;
  return u;
}

function parseAn1Games(html = "", limit = 20) {
  const byUrl = new Map();

  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']*\.html)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const fullMatch = m[0] || "";
    const pageUrl = toAn1Url(m[1]);
    const innerHtml = m[2] || "";
    if (!isGameArticleUrl(pageUrl)) continue;

    const slug = pageUrl.split("/").pop().replace(/\.html$/i, "");
    const matchIndex = m.index ?? 0;

    const windowBefore = html.slice(Math.max(0, matchIndex - 500), matchIndex);
    const windowAfter = html.slice(
      matchIndex + fullMatch.length,
      matchIndex + fullMatch.length + 500
    );

    const image =
      extractImageFromSnippet(innerHtml) ||
      extractImageFromSnippet(windowBefore) ||
      extractImageFromSnippet(windowAfter) ||
      null;

    const altMatch = (innerHtml + " " + windowBefore + " " + windowAfter).match(
      /<img\b[^>]*\balt=["']([^"']+)["'][^>]*>/i
    );
    const headingMatch =
      innerHtml.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i) ||
      innerHtml.match(
        /class=["'][^"']*(?:title|name|game-title)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i
      ) ||
      windowAfter.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i);

    const candidateRawTitle = headingMatch?.[1] || altMatch?.[1] || "";
    const title = cleanGameTitle(candidateRawTitle, slug);
    if (!title || title.length < 2) continue;

    const existing = byUrl.get(pageUrl);
    if (!existing) {
      byUrl.set(pageUrl, {
        id: slug,
        source: "an1.com",
        title,
        image,
        url: pageUrl,
      });
    } else {
      if (!existing.image && image) existing.image = image;
      const isCurrentlySlug = existing.title.toLowerCase() === formatSlugTitle(slug).toLowerCase();
      if (isCurrentlySlug && title.toLowerCase() !== formatSlugTitle(slug).toLowerCase()) {
        existing.title = title;
      }
    }
  }

  return [...byUrl.values()].filter((g) => isGameArticleUrl(g.url)).slice(0, limit);
}

async function scrapeAn1Search(query, limit = 20) {
  const q = String(query || "").trim();
  const safeLimit = Math.min(30, Math.max(1, parseInt(limit, 10) || 20));
  const qLower = q.toLowerCase();
  const isNew = ["new", "latest", "recent"].includes(qLower);

  const home = await fetchAn1Html(`${AN1_ORIGIN}/`, 8000);
  const homeGames = home.ok && home.html ? parseAn1Games(home.html, 50) : [];

  if (isNew) {
    if (!home.ok) {
      return {
        ok: false,
        source: AN1_ORIGIN,
        endpoint: "/search",
        query: q,
        error: home.error,
        blocked: home.blocked,
        results: [],
      };
    }

    return {
      ok: homeGames.length > 0,
      source: AN1_ORIGIN,
      endpoint: "/search",
      query: q,
      category: "new",
      total: Math.min(homeGames.length, safeLimit),
      results: homeGames.slice(0, safeLimit),
      ...(homeGames.length === 0 ? { error: "No games parsed from an1.com homepage" } : {}),
    };
  }

  const candidateSearchUrls = [
    `${AN1_ORIGIN}/?do=search&subaction=search&q=${encodeURIComponent(q)}`,
    `${AN1_ORIGIN}/index.php?do=search&subaction=search&story=${encodeURIComponent(q)}`,
    `${AN1_ORIGIN}/search/${encodeURIComponent(q)}/`,
  ];

  let isBlocked = Boolean(home.blocked);
  let lastError = home.error || `No games found on an1.com for "${q}"`;

  for (const sUrl of candidateSearchUrls) {
    const res = await fetchAn1Html(sUrl, 8000);
    if (!res.ok) {
      lastError = res.error || lastError;
      if (res.blocked) isBlocked = true;
      continue;
    }
    const parsed = parseAn1Games(res.html, safeLimit);
    if (parsed.length > 0) {
      return {
        ok: true,
        source: AN1_ORIGIN,
        endpoint: "/search",
        query: q,
        total: parsed.length,
        results: parsed,
      };
    }
  }

  const matchedFromHome = homeGames.filter(
    (g) =>
      g.title.toLowerCase().includes(qLower) ||
      g.url.toLowerCase().includes(qLower.replace(/\s+/g, "-"))
  );

  if (matchedFromHome.length > 0) {
    return {
      ok: true,
      source: AN1_ORIGIN,
      endpoint: "/search",
      query: q,
      total: matchedFromHome.slice(0, safeLimit).length,
      results: matchedFromHome.slice(0, safeLimit),
    };
  }

  return {
    ok: false,
    source: AN1_ORIGIN,
    endpoint: "/search",
    query: q,
    total: 0,
    results: [],
    blocked: isBlocked,
    error: lastError,
  };
}

async function resolveAn1GamePage(query = "", gameUrl = "") {
  if (gameUrl && isGameArticleUrl(gameUrl)) {
    return { ok: true, url: toAn1Url(gameUrl) };
  }
  const q = String(query || "").trim();
  if (!q) return { ok: false, error: "Provide 'q', 'search', or an1.com game 'url'" };

  const search = await scrapeAn1Search(q, 10);
  if (search.ok && Array.isArray(search.results)) {
    const validGame = search.results.find((r) => isGameArticleUrl(r?.url));
    if (validGame) {
      return {
        ok: true,
        url: validGame.url,
        titleHint: validGame.title,
        imageHint: validGame.image || null,
      };
    }
  }

  const slug = q
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug) {
    const candidate = `${AN1_ORIGIN}/${slug}.html`;
    if (isGameArticleUrl(candidate)) {
      return { ok: true, url: candidate, guessedSlug: true };
    }
  }

  return { ok: false, error: search.error || "Game page not found on an1.com" };
}

async function scrapeAn1Info(query = "", gameUrl = "") {
  const resolved = await resolveAn1GamePage(query, gameUrl);
  if (!resolved.ok || !resolved.url || !isGameArticleUrl(resolved.url)) {
    return {
      ok: false,
      source: AN1_ORIGIN,
      endpoint: "/info",
      query,
      error: resolved.error || "Valid game page not found on an1.com",
    };
  }

  const page = await fetchAn1Html(resolved.url, 8000);
  if (!page.ok || !page.html) {
    return {
      ok: false,
      source: AN1_ORIGIN,
      endpoint: "/info",
      query,
      url: resolved.url,
      blocked: page.blocked,
      error: page.error,
    };
  }

  const html = page.html;
  const slug = resolved.url.split("/").pop().replace(/\.html$/i, "");

  const ogTitle = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = cleanGameTitle(ogTitle?.[1] || h1?.[1] || resolved.titleHint || query, slug);

  const ogImage = html.match(/<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
  const coverImage = (ogImage ? toAn1Url(ogImage[1]) : null) || resolved.imageHint || null;

  const ogDesc =
    html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i);
  const descBlock = html.match(
    /<div\b[^>]*class=["'][^"']*(?:description|desc|box_text|app-desc|spoiler)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  const description = stripTags(ogDesc?.[1] || descBlock?.[1] || "");

  const ssSet = new Set();
  for (const m of html.matchAll(/<img\b[^>]*\b(?:data-src|src)=["']([^"']+)["'][^>]*>/gi)) {
    const imgUrl = toAn1Url(m[1]);
    if (!imgUrl) continue;
    if (/logo|icon|avatar|flag|sprite|banner|favicon/i.test(imgUrl)) continue;
    if (/\.(?:jpg|jpeg|png|webp)(?:$|\?)/i.test(imgUrl)) {
      ssSet.add(imgUrl);
      if (ssSet.size >= 20) break;
    }
  }

  const ss = [...ssSet];
  const image = coverImage || ss[0] || null;

  return {
    ok: Boolean(title || description || image || ss.length > 0),
    source: AN1_ORIGIN,
    endpoint: "/info",
    query,
    url: resolved.url,
    title: title || null,
    description: description || null,
    image,
    screenshots: ss,
    ss,
    totalScreenshots: ss.length,
  };
}

async function scrapeAn1Dl(query = "", gameUrl = "") {
  const resolved = await resolveAn1GamePage(query, gameUrl);
  if (!resolved.ok || !resolved.url || !isGameArticleUrl(resolved.url)) {
    return {
      ok: false,
      source: AN1_ORIGIN,
      endpoint: "/dl",
      query,
      error: resolved.error || "Valid game page not found on an1.com",
    };
  }

  const page = await fetchAn1Html(resolved.url, 8000);
  if (!page.ok || !page.html) {
    return {
      ok: false,
      source: AN1_ORIGIN,
      endpoint: "/dl",
      query,
      url: resolved.url,
      blocked: page.blocked,
      error: page.error,
    };
  }

  const html = page.html;
  const slug = resolved.url.split("/").pop().replace(/\.html$/i, "");
  const ogTitle = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = cleanGameTitle(ogTitle?.[1] || h1?.[1] || resolved.titleHint || query, slug);

  const downloads = [];
  const seenUrls = new Set();

  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = toAn1Url(m[1]);
    const label = stripTags(m[2]) || "AN1 Download";
    if (!href || seenUrls.has(href) || href === AN1_ORIGIN || href === `${AN1_ORIGIN}/`) continue;
    if (isImageOrScreenshotUrl(href)) continue;

    if (/\/download|\/dl\b|file_\d+[^"']*\.html|\.(?:apk|xapk|zip|obb)(?:$|\?)|download/i.test(href + " " + label)) {
      seenUrls.add(href);
      downloads.push({ name: label, url: href });
      if (downloads.length >= 10) break;
    }
  }

  const dl = downloads[0]?.url || null;

  return {
    ok: Boolean(dl),
    source: AN1_ORIGIN,
    endpoint: "/dl",
    query,
    gamePageUrl: resolved.url,
    title: title || null,
    dl,
    downloadUrl: dl,
    downloads,
    ...(downloads.length === 0
      ? { error: "No download link found on an1.com page (may require dynamic button/JS)" }
      : {}),
  };
}

export default {
  async fetch(req, ctx) {
    if (req.method === "OPTIONS") {
      return jsonRes({ ok: true }, 200, "BYPASS");
    }

    const url = new URL(req.url);
    const route = url.pathname.replace(/\/+$/, "") || "/";
    const bypassCache = url.searchParams.has("nocache") || url.searchParams.has("fresh");

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });

    if (req.method === "GET" && !bypassCache) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("X-Cache", "HIT");
        return new Response(cached.body, { status: cached.status, headers });
      }
    }

    try {
      const q = (
        url.searchParams.get("q") ||
        url.searchParams.get("search") ||
        url.searchParams.get("name") ||
        ""
      ).trim();

      const gameUrl = (
        url.searchParams.get("url") ||
        url.searchParams.get("page") ||
        url.searchParams.get("dl") ||
        ""
      ).trim();

      if (route === "/search") {
        if (!q) {
          return jsonRes(
            { ok: false, source: AN1_ORIGIN, error: "Query parameter 'q' or 'search' is required" },
            400,
            "BYPASS"
          );
        }
        const limit = url.searchParams.get("limit") || "20";
        const data = await scrapeAn1Search(q, limit);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && !bypassCache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/info") {
        if (!q && !gameUrl) {
          return jsonRes(
            {
              ok: false,
              source: AN1_ORIGIN,
              error: "Query parameter 'q', 'search', or 'url' is required",
            },
            400,
            "BYPASS"
          );
        }
        const data = await scrapeAn1Info(q, gameUrl);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && !bypassCache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/dl") {
        if (!q && !gameUrl) {
          return jsonRes(
            {
              ok: false,
              source: AN1_ORIGIN,
              error: "Query parameter 'q', 'search', or 'url' is required",
            },
            400,
            "BYPASS"
          );
        }
        const data = await scrapeAn1Dl(q, gameUrl);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && !bypassCache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      return jsonRes(
        {
          ok: false,
          source: AN1_ORIGIN,
          error: "Use /search, /info, or /dl",
          endpoints: [
            "/search?q=new",
            "/search?search=new",
            "/search?q=<keyword>",
            "/info?q=<game>",
            "/dl?q=<game>",
          ],
        },
        404,
        "BYPASS"
      );
    } catch (err) {
      return jsonRes(
        { ok: false, source: AN1_ORIGIN, error: err?.message || "Server error" },
        500,
        "BYPASS"
      );
    }
  },
};
