const AN1_ORIGIN = "https://an1.com";

const CREATOR = "👨‍💻 SHADOW MOVIE X MAIN OWNER 👨‍💻";

const IGNORED_SLUGS = new Set([
  "faq.html",
  "dmca.html",
  "privacy-policy.html",
  "terms-of-use.html",
  "contact.html",
  "about.html",
  "rules.html",
]);

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: `${AN1_ORIGIN}/`,
};

function decodeHtml(str = "") {
  return String(str || "")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : _;
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .trim();
}

function stripTags(html = "") {
  return decodeHtml(String(html || "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function cleanGameTitle(raw = "") {
  const cleaned = stripTags(raw)
    .replace(/^Download\s+/i, "")
    .replace(/\s+free\s+on\s+android.*$/i, "")
    .replace(/\s+for\s+android.*$/i, "")
    .replace(/\s*\|\s*AN1.*$/i, "")
    .replace(/\s*-\s*AN1.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || stripTags(raw);
}

function toAbsUrl(href = "", base = AN1_ORIGIN) {
  if (!href) return null;
  try {
    const u = new URL(String(href).trim(), base);
    if (!/^https?:$/i.test(u.protocol)) return null;
    return u.toString();
  } catch (_) {
    return null;
  }
}

function isGameArticleUrl(urlStr = "") {
  try {
    const u = new URL(urlStr);
    if (!/(^|\.)an1\.com$/i.test(u.hostname)) return false;
    const p = u.pathname.replace(/^\/+/, "");
    if (!p || p.endsWith("/")) return false;
    if (IGNORED_SLUGS.has(p.toLowerCase())) return false;
    if (/^file_\d+[^/]*\.html$/i.test(p)) return false;
    if (/^(?:uploads|assets|static|templates|engine|tags|category|page|search)\//i.test(p)) {
      return false;
    }
    return /^\d+-[a-z0-9-]+\.html$/i.test(p) || /\.html$/i.test(p);
  } catch (_) {
    return false;
  }
}

function extractSizeLabel(text = "") {
  const m = String(text || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB|KB))/i);
  return m ? m[1].replace(/\s+/g, "") : null;
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: DEFAULT_HEADERS,
    redirect: "follow",
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status} for ${url}`);
  }
  const html = await res.text();
  return { html, finalUrl: res.url || url };
}

function parseSearchResults(html, baseUrl = AN1_ORIGIN) {
  const results = [];
  const seen = new Set();

  const cardRegex = /<div[^>]*class="[^"]*(?:item|app|game|short|entry|box)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  for (const m of html.matchAll(cardRegex)) {
    const block = m[1] || "";
    const hrefMatch = block.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!hrefMatch) continue;
    const absUrl = toAbsUrl(hrefMatch[1], baseUrl);
    if (!absUrl || !isGameArticleUrl(absUrl) || seen.has(absUrl)) continue;

    const titleAttr = block.match(/(?:title|alt)=["']([^"']{2,180})["']/i);
    const titleText = cleanGameTitle(titleAttr?.[1] || hrefMatch[2] || "");
    if (!titleText) continue;

    const imgMatch = block.match(/<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i);
    const image = imgMatch ? toAbsUrl(imgMatch[1], baseUrl) : null;

    seen.add(absUrl);
    results.push({
      title: titleText,
      url: absUrl,
      image,
    });
  }

  if (results.length === 0) {
    for (const m of html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const absUrl = toAbsUrl(m[1], baseUrl);
      if (!absUrl || !isGameArticleUrl(absUrl) || seen.has(absUrl)) continue;
      const titleText = cleanGameTitle(m[2] || "");
      if (!titleText || titleText.length < 2 || titleText.length > 140) continue;

      seen.add(absUrl);
      results.push({
        title: titleText,
        url: absUrl,
        image: null,
      });
    }
  }

  return results;
}

async function resolveGamePage(queryOrUrl) {
  const trimmed = String(queryOrUrl || "").trim();
  if (/^https?:\/\//i.test(trimmed) && isGameArticleUrl(trimmed)) {
    const { html, finalUrl } = await fetchHtml(trimmed);
    return { url: finalUrl, html };
  }

  if (trimmed.toLowerCase() === "new") {
    const { html, finalUrl } = await fetchHtml(`${AN1_ORIGIN}/`);
    const list = parseSearchResults(html, finalUrl);
    if (!list.length) throw new Error("Could not load latest games from AN1");
    const first = list[0];
    const page = await fetchHtml(first.url);
    return { url: page.finalUrl, html: page.html };
  }

  const searchUrl = `${AN1_ORIGIN}/?do=search&subaction=search&story=${encodeURIComponent(trimmed)}`;
  const { html: searchHtml, finalUrl: searchFinal } = await fetchHtml(searchUrl);
  const list = parseSearchResults(searchHtml, searchFinal);
  if (!list.length) {
    throw new Error(`No game found for query: ${trimmed}`);
  }

  const pick = list[0];
  const page = await fetchHtml(pick.url);
  return { url: page.finalUrl, html: page.html };
}

function parseGameInfo(html, pageUrl) {
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);

  const rawTitle = h1Match?.[1] || ogTitle?.[1] || titleTag?.[1] || "";
  const title = cleanGameTitle(rawTitle);

  const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const postImg = html.match(/<img[^>]+(?:data-src|src)=["']([^"']*\/uploads\/posts\/[^"']+)["']/i);
  const image = toAbsUrl(ogImg?.[1] || postImg?.[1] || "", pageUrl);

  const metaDesc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  const descBlock = html.match(/<div[^>]*class="[^"]*(?:description|desc|text|entry)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const description = stripTags(descBlock?.[1] || metaDesc?.[1] || "");

  const ssSet = new Set();
  for (const m of html.matchAll(/<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/gi)) {
    const abs = toAbsUrl(m[1], pageUrl);
    if (!abs) continue;
    if (/\/uploads\/(?:screenshots|posts)\//i.test(abs) && !/avatar|icon|logo/i.test(abs)) {
      ssSet.add(abs);
    }
  }
  if (image) ssSet.add(image);

  const screenshots = [...ssSet];

  return {
    url: pageUrl,
    title,
    description,
    image,
    screenshots,
    ss: screenshots,
    totalScreenshots: screenshots.length,
  };
}

async function parseGameDownload(html, pageUrl, titleFallback = "") {
  const downloads = [];
  const seenUrls = new Set();

  for (const m of html.matchAll(/<a[^>]+href=["']([^"']*file_\d+[^"']*\.html)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const abs = toAbsUrl(m[1], pageUrl);
    if (!abs || seenUrls.has(abs)) continue;
    seenUrls.add(abs);
    const label = stripTags(m[2] || "") || "Download";
    const size = extractSizeLabel(label);
    downloads.push({ name: label, size, url: abs });
  }

  if (downloads.length === 0) {
    const idMatch = pageUrl.match(/\/(\d+)-[^/]+\.html/i);
    if (idMatch?.[1]) {
      const dwUrl = `${AN1_ORIGIN}/file_${idMatch[1]}-dw.html`;
      const sizeMatch = html.match(/Download\s*\(([^)]+)\)/i);
      const label = sizeMatch ? `Download (${sizeMatch[1].trim()})` : "Download";
      downloads.push({
        name: label,
        size: extractSizeLabel(label),
        url: dwUrl,
      });
    }
  }

  const dl = downloads[0]?.url || null;
  const primarySize = downloads.find((d) => d.size)?.size || null;

  return {
    gamePageUrl: pageUrl,
    title: titleFallback || null,
    size: primarySize,
    dl,
    downloadUrl: dl,
    downloads,
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const q = (url.searchParams.get("q") || url.searchParams.get("search") || "").trim();
    const targetUrl = (url.searchParams.get("url") || "").trim();

    try {
      if (pathname === "/") {
        return jsonResponse({
          creator: CREATOR,
          ok: true,
          source: AN1_ORIGIN,
          endpoints: {
            search: "/search?q=new or /search?q=<game>",
            info: "/info?q=<game> or /info?url=<an1_game_url>",
            dl: "/dl?q=<game> or /dl?url=<an1_game_url>",
          },
        });
      }

      if (pathname === "/search") {
        if (!q) {
          return jsonResponse({ creator: CREATOR, ok: false, error: "Missing query parameter 'q'" }, 400);
        }

        const isNew = q.toLowerCase() === "new";
        const fetchTarget = isNew
          ? `${AN1_ORIGIN}/`
          : `${AN1_ORIGIN}/?do=search&subaction=search&story=${encodeURIComponent(q)}`;

        const { html, finalUrl } = await fetchHtml(fetchTarget);
        const results = parseSearchResults(html, finalUrl);

        return jsonResponse({
          creator: CREATOR,
          ok: true,
          source: AN1_ORIGIN,
          endpoint: "/search",
          query: q,
          ...(isNew ? { category: "new" } : {}),
          total: results.length,
          results,
        });
      }

      if (pathname === "/info") {
        const input = targetUrl || q;
        if (!input) {
          return jsonResponse({ creator: CREATOR, ok: false, error: "Missing 'q' or 'url'" }, 400);
        }

        const resolved = await resolveGamePage(input);
        const info = parseGameInfo(resolved.html, resolved.url);

        return jsonResponse({
          creator: CREATOR,
          ok: true,
          source: AN1_ORIGIN,
          endpoint: "/info",
          query: q || input,
          ...info,
        });
      }

      if (pathname === "/dl") {
        const input = targetUrl || q;
        if (!input) {
          return jsonResponse({ creator: CREATOR, ok: false, error: "Missing 'q' or 'url'" }, 400);
        }

        const resolved = await resolveGamePage(input);
        const info = parseGameInfo(resolved.html, resolved.url);
        const dlInfo = await parseGameDownload(resolved.html, resolved.url, info.title);

        return jsonResponse({
          creator: CREATOR,
          ok: Boolean(dlInfo.dl),
          source: AN1_ORIGIN,
          endpoint: "/dl",
          query: q || input,
          ...dlInfo,
        });
      }

      return jsonResponse({ creator: CREATOR, ok: false, error: "Endpoint not found" }, 404);
    } catch (err) {
      return jsonResponse(
        {
          creator: CREATOR,
          ok: false,
          error: err.message || "Internal error",
        },
        500
      );
    }
  },
};
