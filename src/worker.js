// Shadow Movie X Games API: /search, /info, /dl

const CREATOR = "👨‍💻 SHADOW MOVIE X MAIN OWNER 👨‍💻";
const CACHE_TTL_SEC = 900;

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

function isSafeHttpUrl(raw = "") {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch (_) {
    return false;
  }
}

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ShadowGamesAPI/2.0)",
        Accept: "application/json",
      },
      cf: { cacheTtl: CACHE_TTL_SEC, cacheEverything: true },
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 500, error: err?.message || "Fetch error", data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCheapSharkList(query, limit = 10) {
  const url = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(
    query
  )}&limit=${limit}`;
  const res = await fetchJson(url, 8000);
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data.map((item) => ({
    id: item.gameID || null,
    steamAppId: item.steamAppID || null,
    title: item.external || null,
    cheapestPrice: item.cheapest || null,
    dealUrl: item.cheapestDealID
      ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(item.cheapestDealID)}`
      : null,
    image: item.thumb || null,
  }));
}

async function fetchSteamDetails(steamAppId) {
  if (!steamAppId) return null;
  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(
    steamAppId
  )}&l=english`;
  const res = await fetchJson(url, 8000);
  const entry = res.ok ? res.data?.[String(steamAppId)] : null;
  if (!entry?.success || !entry?.data) return null;

  const d = entry.data;
  const screenshots = Array.isArray(d.screenshots)
    ? d.screenshots.map((s) => s.path_full || s.path_thumbnail).filter(Boolean)
    : [];

  return {
    title: d.name || null,
    description:
      d.short_description ||
      (d.detailed_description ? d.detailed_description.replace(/<[^>]+>/g, " ").trim() : null),
    image: d.header_image || d.capsule_imagev5 || screenshots[0] || null,
    screenshots,
    steamUrl: `https://store.steampowered.com/app/${steamAppId}/`,
    website: d.website || null,
  };
}

async function fetchWikipediaGameInfo(query) {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    `${query} video game`
  )}&format=json&origin=*`;
  const sRes = await fetchJson(searchUrl, 7000);
  const firstTitle = sRes.ok ? sRes.data?.query?.search?.[0]?.title : null;
  if (!firstTitle) return null;

  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    firstTitle
  )}`;
  const sumRes = await fetchJson(summaryUrl, 7000);
  if (!sumRes.ok || !sumRes.data) return null;

  const mediaUrl = `https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(
    firstTitle
  )}`;
  const mediaRes = await fetchJson(mediaUrl, 7000);

  const mediaImages =
    mediaRes.ok && Array.isArray(mediaRes.data?.items)
      ? mediaRes.data.items
          .filter((it) => it.type === "image")
          .flatMap((it) => (Array.isArray(it.srcset) ? it.srcset.map((x) => x.src) : []))
          .filter((src) => typeof src === "string" && isSafeHttpUrl(src))
          .filter((v, i, a) => a.indexOf(v) === i)
          .slice(0, 15)
      : [];

  const mainImg =
    sumRes.data?.originalimage?.source ||
    sumRes.data?.thumbnail?.source ||
    mediaImages[0] ||
    null;

  return {
    title: sumRes.data?.title || firstTitle,
    description: sumRes.data?.extract || null,
    image: mainImg,
    screenshots: mediaImages,
    wikiUrl: sumRes.data?.content_urls?.desktop?.page || null,
  };
}

// 1. /search -> Game search
async function handleSearch(query, limit = 10) {
  const q = String(query || "").trim();
  const safeLimit = Math.min(20, Math.max(1, parseInt(limit, 10) || 10));

  const csList = await fetchCheapSharkList(q, safeLimit);
  const results = csList.map((g) => {
    const steamImg = g.steamAppId
      ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.steamAppId}/header.jpg`
      : null;
    return {
      id: g.id,
      steamAppId: g.steamAppId,
      title: g.title,
      image: steamImg || g.image || null,
      cheapestPrice: g.cheapestPrice,
    };
  });

  return {
    ok: results.length > 0,
    endpoint: "/search",
    query: q,
    total: results.length,
    results,
    ...(results.length === 0 ? { error: `No games found for "${q}"` } : {}),
  };
}

// 2. /info -> Description + Cover Image + Screenshots (ss)
async function handleInfo(query, steamAppId = "") {
  const q = String(query || "").trim();
  let appId = String(steamAppId || "").trim();

  const [csList, wiki] = await Promise.all([
    q ? fetchCheapSharkList(q, 5) : Promise.resolve([]),
    q ? fetchWikipediaGameInfo(q) : Promise.resolve(null),
  ]);

  if (!appId && csList.length > 0) {
    const foundSteam = csList.find((x) => x.steamAppId);
    if (foundSteam) appId = String(foundSteam.steamAppId);
  }

  const steam = appId ? await fetchSteamDetails(appId) : null;

  const ss = [
    ...(Array.isArray(steam?.screenshots) ? steam.screenshots : []),
    ...(Array.isArray(wiki?.screenshots) ? wiki.screenshots : []),
    ...(csList[0]?.image ? [csList[0].image] : []),
  ].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

  const image =
    steam?.image ||
    wiki?.image ||
    (appId
      ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`
      : null) ||
    csList[0]?.image ||
    null;

  const title = steam?.title || csList[0]?.title || wiki?.title || q || null;
  const description = steam?.description || wiki?.description || null;

  if (!title && !description && !image && ss.length === 0) {
    return {
      ok: false,
      endpoint: "/info",
      query: q,
      error: "Game info not found",
    };
  }

  return {
    ok: true,
    endpoint: "/info",
    query: q,
    title,
    description,
    image,
    screenshots: ss,
    ss,
    totalScreenshots: ss.length,
  };
}

// 3. /dl -> Game download links
async function handleDl(query, steamAppId = "", customDlUrl = "") {
  const q = String(query || "").trim();
  let appId = String(steamAppId || "").trim();

  const csList = q ? await fetchCheapSharkList(q, 5) : [];
  if (!appId && csList.length > 0) {
    const foundSteam = csList.find((x) => x.steamAppId);
    if (foundSteam) appId = String(foundSteam.steamAppId);
  }

  const steam = appId ? await fetchSteamDetails(appId) : null;
  const title = steam?.title || csList[0]?.title || q || "Game";

  const downloads = [];

  if (customDlUrl && isSafeHttpUrl(customDlUrl)) {
    downloads.push({
      name: "Direct Download",
      url: customDlUrl.trim(),
    });
  }

  if (appId) {
    downloads.push({
      name: "Steam Store",
      url: `https://store.steampowered.com/app/${appId}/`,
    });
  }

  if (csList[0]?.dealUrl && isSafeHttpUrl(csList[0].dealUrl)) {
    downloads.push({
      name: "Store Link",
      url: csList[0].dealUrl,
    });
  }

  if (steam?.website && isSafeHttpUrl(steam.website)) {
    downloads.push({
      name: "Official Website",
      url: steam.website,
    });
  }

  downloads.push({
    name: "Search Download",
    url: `https://www.google.com/search?q=${encodeURIComponent(`${title} download`)}`,
  });

  const dl = downloads[0]?.url || null;

  return {
    ok: Boolean(dl),
    endpoint: "/dl",
    query: q,
    title,
    dl,
    downloadUrl: dl,
    downloads,
  };
}

export default {
  async fetch(req, ctx) {
    if (req.method === "OPTIONS") {
      return jsonRes({ ok: true }, 200, "BYPASS");
    }

    const url = new URL(req.url);
    const route = url.pathname.replace(/\/+$/, "") || "/";

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });

    if (req.method === "GET") {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("X-Cache", "HIT");
        return new Response(cached.body, { status: cached.status, headers });
      }
    }

    try {
      const q = (url.searchParams.get("q") || url.searchParams.get("name") || "").trim();
      const steamAppId = (
        url.searchParams.get("steamAppId") ||
        url.searchParams.get("appid") ||
        ""
      ).trim();
      const customDlUrl = (
        url.searchParams.get("dl") ||
        url.searchParams.get("url") ||
        url.searchParams.get("download") ||
        ""
      ).trim();

      if (route === "/search") {
        if (!q) {
          return jsonRes({ ok: false, error: "Query parameter 'q' is required" }, 400, "BYPASS");
        }
        const limit = url.searchParams.get("limit") || "10";
        const data = await handleSearch(q, limit);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/info") {
        if (!q && !steamAppId) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q' or 'steamAppId' is required" },
            400,
            "BYPASS"
          );
        }
        const data = await handleInfo(q, steamAppId);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/dl") {
        if (!q && !steamAppId && !customDlUrl) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q', 'steamAppId', or 'dl' is required" },
            400,
            "BYPASS"
          );
        }
        const data = await handleDl(q, steamAppId, customDlUrl);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      return jsonRes(
        {
          ok: false,
          error: "Use /search, /info, or /dl",
          endpoints: ["/search?q=<game>", "/info?q=<game>", "/dl?q=<game>"],
        },
        404,
        "BYPASS"
      );
    } catch (err) {
      return jsonRes({ ok: false, error: err?.message || "Server error" }, 500, "BYPASS");
    }
  },
};
