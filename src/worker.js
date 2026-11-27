// Game Info, Cover Image, Rating & Screenshots Worker (/health, /search, /game, /screenshots)

const CREATOR = "👨‍💻 SHADOW MOVIE X MAIN OWNER 👨‍💻";
const CACHE_TTL_SEC = 900; // 15 minutes cache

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

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ShadowGameInfoAPI/1.0)",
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

function normalizeSearchGame(item = {}) {
  const screenshots = Array.isArray(item.short_screenshots)
    ? item.short_screenshots.map((s) => s.image).filter(Boolean)
    : [];

  return {
    id: item.id || null,
    slug: item.slug || null,
    title: item.name || null,
    released: item.released || null,
    rating: item.rating ?? null,
    ratingTop: item.rating_top ?? 5,
    ratingsCount: item.ratings_count ?? 0,
    metacritic: item.metacritic ?? null,
    playtime: item.playtime ?? 0,
    image: item.background_image || screenshots[0] || null,
    screenshots,
    ss: screenshots,
    platforms: Array.isArray(item.platforms)
      ? item.platforms.map((p) => p?.platform?.name).filter(Boolean)
      : [],
    genres: Array.isArray(item.genres)
      ? item.genres.map((g) => g?.name).filter(Boolean)
      : [],
  };
}

async function searchGames(query = "", page = 1, pageSize = 10) {
  const q = String(query || "").trim();
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeSize = Math.min(20, Math.max(1, parseInt(pageSize, 10) || 10));

  const apiUrl = `https://api.rawg.io/api/games?search=${encodeURIComponent(
    q
  )}&page=${safePage}&page_size=${safeSize}`;

  const res = await fetchJson(apiUrl, 8000);
  if (!res.ok || !Array.isArray(res.data?.results)) {
    return {
      ok: false,
      query: q,
      error: res.error || `Upstream search failed (HTTP ${res.status || 502})`,
      results: [],
    };
  }

  const results = res.data.results.map(normalizeSearchGame);

  return {
    ok: true,
    query: q,
    page: safePage,
    count: res.data.count ?? results.length,
    totalReturned: results.length,
    results,
  };
}

async function getGameFullInfo({ query = "", id = "", slug = "" }) {
  let targetId = id ? String(id).trim() : "";
  let targetSlug = slug ? String(slug).trim() : "";
  let fallbackSearchItem = null;

  if (!targetId && !targetSlug && query) {
    const search = await searchGames(query, 1, 5);
    if (!search.ok || search.results.length === 0) {
      return {
        ok: false,
        query,
        error: search.error || "Game not found",
      };
    }
    fallbackSearchItem = search.results[0];
    targetId = fallbackSearchItem.id ? String(fallbackSearchItem.id) : "";
    targetSlug = fallbackSearchItem.slug || "";
  }

  const gameKey = targetId || targetSlug;
  if (!gameKey) {
    return { ok: false, error: "Provide 'q', 'id', or 'slug'" };
  }

  const detailUrl = `https://api.rawg.io/api/games/${encodeURIComponent(gameKey)}`;
  const ssUrl = `https://api.rawg.io/api/games/${encodeURIComponent(
    gameKey
  )}/screenshots?page_size=20`;

  const [detailRes, ssRes] = await Promise.all([
    fetchJson(detailUrl, 8000),
    fetchJson(ssUrl, 8000),
  ]);

  const d = detailRes.ok ? detailRes.data || {} : {};
  const apiScreenshots =
    ssRes.ok && Array.isArray(ssRes.data?.results)
      ? ssRes.data.results.map((s) => s.image).filter(Boolean)
      : [];

  const screenshots =
    apiScreenshots.length > 0
      ? apiScreenshots
      : fallbackSearchItem?.screenshots || [];

  const image =
    d.background_image ||
    d.background_image_additional ||
    screenshots[0] ||
    fallbackSearchItem?.image ||
    null;

  const images = [
    ...(image ? [image] : []),
    ...(d.background_image_additional ? [d.background_image_additional] : []),
    ...screenshots,
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

  return {
    ok: Boolean(d.name || fallbackSearchItem?.title),
    id: d.id || fallbackSearchItem?.id || null,
    slug: d.slug || fallbackSearchItem?.slug || null,
    title: d.name || fallbackSearchItem?.title || null,
    originalName: d.name_original || null,
    released: d.released || fallbackSearchItem?.released || null,
    tba: Boolean(d.tba),
    rating: d.rating ?? fallbackSearchItem?.rating ?? null,
    ratingTop: d.rating_top ?? 5,
    ratingsCount: d.ratings_count ?? fallbackSearchItem?.ratingsCount ?? 0,
    metacritic: d.metacritic ?? fallbackSearchItem?.metacritic ?? null,
    playtime: d.playtime ?? fallbackSearchItem?.playtime ?? 0,
    website: d.website || null,
    description: d.description_raw || d.description || null,
    image,
    additionalImage: d.background_image_additional || null,
    images,
    screenshots,
    ss: screenshots,
    totalScreenshots: screenshots.length,
    platforms: Array.isArray(d.platforms)
      ? d.platforms.map((p) => p?.platform?.name).filter(Boolean)
      : fallbackSearchItem?.platforms || [],
    genres: Array.isArray(d.genres)
      ? d.genres.map((g) => g?.name).filter(Boolean)
      : fallbackSearchItem?.genres || [],
    developers: Array.isArray(d.developers)
      ? d.developers.map((dev) => dev?.name).filter(Boolean)
      : [],
    publishers: Array.isArray(d.publishers)
      ? d.publishers.map((pub) => pub?.name).filter(Boolean)
      : [],
    tags: Array.isArray(d.tags)
      ? d.tags.slice(0, 12).map((t) => t?.name).filter(Boolean)
      : [],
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

    if (req.method === "GET" && route !== "/health") {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("X-Cache", "HIT");
        return new Response(cached.body, { status: cached.status, headers });
      }
    }

    try {
      if (route === "/" || route === "/health") {
        return jsonRes(
          {
            ok: true,
            status: "ready",
            endpoints: [
              "/search?q=<game_name>&page=1&limit=10",
              "/game?q=<game_name>",
              "/game?id=<game_id>",
              "/game?slug=<game_slug>",
              "/screenshots?q=<game_name>",
            ],
          },
          200,
          "BYPASS"
        );
      }

      if (route === "/search") {
        const q = (url.searchParams.get("q") || "").trim();
        const page = url.searchParams.get("page") || "1";
        const limit = url.searchParams.get("limit") || url.searchParams.get("page_size") || "10";
        if (!q) {
          return jsonRes({ ok: false, error: "Query parameter 'q' is required" }, 400, "BYPASS");
        }
        const data = await searchGames(q, page, limit);
        const resp = jsonRes(data, data.ok ? 200 : 502, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/game" || route === "/info") {
        const q = (url.searchParams.get("q") || url.searchParams.get("name") || "").trim();
        const id = (url.searchParams.get("id") || "").trim();
        const slug = (url.searchParams.get("slug") || "").trim();
        if (!q && !id && !slug) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q', 'id', or 'slug' is required" },
            400,
            "BYPASS"
          );
        }
        const data = await getGameFullInfo({ q, id, slug });
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/screenshots" || route === "/ss") {
        const q = (url.searchParams.get("q") || url.searchParams.get("name") || "").trim();
        const id = (url.searchParams.get("id") || "").trim();
        const slug = (url.searchParams.get("slug") || "").trim();
        if (!q && !id && !slug) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q', 'id', or 'slug' is required" },
            400,
            "BYPASS"
          );
        }
        const info = await getGameFullInfo({ q, id, slug });
        if (!info.ok) {
          return jsonRes(info, 404, "MISS");
        }
        const payload = {
          ok: true,
          id: info.id,
          slug: info.slug,
          title: info.title,
          rating: info.rating,
          image: info.image,
          totalScreenshots: info.totalScreenshots,
          screenshots: info.screenshots,
          ss: info.ss,
        };
        const resp = jsonRes(payload, 200, "MISS");
        if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      return jsonRes({ ok: false, error: "Endpoint not found" }, 404, "BYPASS");
    } catch (err) {
      return jsonRes({ ok: false, error: err?.message || "Server error" }, 500, "BYPASS");
    }
  },
};
