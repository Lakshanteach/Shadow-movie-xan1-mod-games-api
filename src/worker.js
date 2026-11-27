// Zero-key Game Info, Cover Image, Rating, Screenshots (ss) & Download (dl) Worker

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
        "User-Agent": "Mozilla/5.0 (compatible; ShadowGameAPI/2.1)",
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
  const movies = Array.isArray(d.movies)
    ? d.movies.map((m) => m.mp4?.max || m.mp4?.["480"] || m.webm?.max).filter(Boolean)
    : [];

  return {
    title: d.name || null,
    description:
      d.short_description ||
      (d.detailed_description ? d.detailed_description.replace(/<[^>]+>/g, " ").trim() : null),
    about: d.about_the_game ? d.about_the_game.replace(/<[^>]+>/g, " ").trim() : null,
    released: d.release_date?.date || null,
    isFree: Boolean(d.is_free),
    image: d.header_image || d.capsule_imagev5 || screenshots[0] || null,
    screenshots,
    ss: screenshots,
    trailers: movies,
    developers: Array.isArray(d.developers) ? d.developers : [],
    publishers: Array.isArray(d.publishers) ? d.publishers : [],
    genres: Array.isArray(d.genres) ? d.genres.map((g) => g.description).filter(Boolean) : [],
    categories: Array.isArray(d.categories)
      ? d.categories.map((c) => c.description).filter(Boolean)
      : [],
    platforms: [
      ...(d.platforms?.windows ? ["PC (Windows)"] : []),
      ...(d.platforms?.mac ? ["macOS"] : []),
      ...(d.platforms?.linux ? ["Linux"] : []),
    ],
    metacritic: d.metacritic?.score ?? null,
    website: d.website || null,
    steamUrl: `https://store.steampowered.com/app/${steamAppId}/`,
  };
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
    cheapestDealId: item.cheapestDealID || null,
    image: item.thumb || null,
    screenshots: item.thumb ? [item.thumb] : [],
    ss: item.thumb ? [item.thumb] : [],
    dealUrl: item.cheapestDealID
      ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(item.cheapestDealID)}`
      : null,
  }));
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
    ss: mediaImages,
    wikiUrl: sumRes.data?.content_urls?.desktop?.page || null,
  };
}

function buildDownloads({ steam, csItem, wiki, customDlUrl, title }) {
  const downloads = [];

  if (customDlUrl && isSafeHttpUrl(customDlUrl)) {
    downloads.push({
      label: "Direct / Custom Download",
      type: "direct",
      url: customDlUrl.trim(),
    });
  }

  if (steam?.steamUrl && isSafeHttpUrl(steam.steamUrl)) {
    downloads.push({
      label: "Steam Store",
      type: "store",
      url: steam.steamUrl,
    });
  }

  if (csItem?.dealUrl && isSafeHttpUrl(csItem.dealUrl)) {
    downloads.push({
      label: "Store Deal / Link",
      type: "deal",
      url: csItem.dealUrl,
    });
  }

  if (steam?.website && isSafeHttpUrl(steam.website)) {
    downloads.push({
      label: "Official Website",
      type: "official",
      url: steam.website,
    });
  }

  const queryText = encodeURIComponent(`${title || ""} download`.trim());
  downloads.push({
    label: "Web Search Download",
    type: "search",
    url: `https://www.google.com/search?q=${queryText}`,
  });

  const primaryDl = downloads[0]?.url || null;
  const dlLinks = downloads.map((d) => d.url);

  return {
    dl: primaryDl,
    download: primaryDl,
    downloadUrl: primaryDl,
    dlLinks,
    downloads,
  };
}

async function searchGames(query, limit = 10, customDlUrl = "") {
  const q = String(query || "").trim();
  const safeLimit = Math.min(20, Math.max(1, parseInt(limit, 10) || 10));

  const [csList, wiki] = await Promise.all([
    fetchCheapSharkList(q, safeLimit),
    fetchWikipediaGameInfo(q),
  ]);

  const results = csList.map((g, idx) => {
    const steamImg = g.steamAppId
      ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.steamAppId}/header.jpg`
      : null;
    const bestImg = steamImg || g.image || (idx === 0 ? wiki?.image : null) || null;
    const ss = [
      ...(steamImg ? [steamImg] : []),
      ...(g.image ? [g.image] : []),
      ...(idx === 0 && Array.isArray(wiki?.screenshots) ? wiki.screenshots : []),
    ].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

    const dlPack = buildDownloads({
      steam: g.steamAppId
        ? { steamUrl: `https://store.steampowered.com/app/${g.steamAppId}/` }
        : null,
      csItem: g,
      wiki: idx === 0 ? wiki : null,
      customDlUrl: idx === 0 ? customDlUrl : "",
      title: g.title || q,
    });

    return {
      id: g.id,
      steamAppId: g.steamAppId,
      title: g.title,
      cheapestPrice: g.cheapestPrice,
      image: bestImg,
      screenshots: ss,
      ss,
      dl: dlPack.dl,
      download: dlPack.download,
      downloadUrl: dlPack.downloadUrl,
      downloads: dlPack.downloads,
    };
  });

  if (results.length === 0 && wiki?.title) {
    const dlPack = buildDownloads({
      steam: null,
      csItem: null,
      wiki,
      customDlUrl,
      title: wiki.title,
    });
    results.push({
      id: null,
      steamAppId: null,
      title: wiki.title,
      cheapestPrice: null,
      image: wiki.image,
      screenshots: wiki.screenshots || [],
      ss: wiki.ss || [],
      dl: dlPack.dl,
      download: dlPack.download,
      downloadUrl: dlPack.downloadUrl,
      downloads: dlPack.downloads,
    });
  }

  return {
    ok: results.length > 0,
    query: q,
    totalReturned: results.length,
    results,
    ...(results.length === 0 ? { error: `No games found for "${q}"` } : {}),
  };
}

async function getGameFullInfo({ query = "", steamAppId = "", customDlUrl = "" }) {
  const q = String(query || "").trim();
  let appId = steamAppId ? String(steamAppId).trim() : "";

  const [csList, wiki] = await Promise.all([
    q ? fetchCheapSharkList(q, 5) : Promise.resolve([]),
    q ? fetchWikipediaGameInfo(q) : Promise.resolve(null),
  ]);

  if (!appId && csList.length > 0) {
    const withSteam = csList.find((x) => x.steamAppId);
    if (withSteam) appId = String(withSteam.steamAppId);
  }

  const steam = appId ? await fetchSteamDetails(appId) : null;

  const screenshots = [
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

  const images = [...(image ? [image] : []), ...screenshots].filter(
    (v, i, a) => Boolean(v) && a.indexOf(v) === i
  );

  const title = steam?.title || csList[0]?.title || wiki?.title || q || null;
  const description = steam?.description || wiki?.description || null;
  const rating = steam?.metacritic ? Number((steam.metacritic / 20).toFixed(2)) : null;

  if (!title && !image && screenshots.length === 0) {
    return {
      ok: false,
      query: q,
      error: "Game information not found",
    };
  }

  const dlPack = buildDownloads({
    steam,
    csItem: csList[0] || null,
    wiki,
    customDlUrl,
    title,
  });

  return {
    ok: true,
    query: q,
    id: csList[0]?.id || null,
    steamAppId: appId || null,
    title,
    released: steam?.released || null,
    rating,
    ratingScale: "0-5 (from Metacritic when available)",
    metacritic: steam?.metacritic ?? null,
    isFree: steam?.isFree ?? null,
    cheapestPrice: csList[0]?.cheapestPrice || null,
    website: steam?.website || steam?.steamUrl || wiki?.wikiUrl || null,
    dl: dlPack.dl,
    download: dlPack.download,
    downloadUrl: dlPack.downloadUrl,
    dlLinks: dlPack.dlLinks,
    downloads: dlPack.downloads,
    description,
    about: steam?.about || null,
    image,
    images,
    screenshots,
    ss: screenshots,
    totalScreenshots: screenshots.length,
    trailers: steam?.trailers || [],
    platforms: steam?.platforms || [],
    genres: steam?.genres || [],
    categories: steam?.categories || [],
    developers: steam?.developers || [],
    publishers: steam?.publishers || [],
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
      const customDlUrl = (
        url.searchParams.get("dl") ||
        url.searchParams.get("dlUrl") ||
        url.searchParams.get("download") ||
        ""
      ).trim();

      if (route === "/" || route === "/health") {
        return jsonRes(
          {
            ok: true,
            status: "ready",
            endpoints: [
              "/search?q=<game_name>&limit=10",
              "/game?q=<game_name>",
              "/game?steamAppId=<id>",
              "/dl?q=<game_name>",
              "/screenshots?q=<game_name>",
            ],
          },
          200,
          "BYPASS"
        );
      }

      if (route === "/search") {
        const q = (url.searchParams.get("q") || "").trim();
        const limit = url.searchParams.get("limit") || "10";
        if (!q) {
          return jsonRes({ ok: false, error: "Query parameter 'q' is required" }, 400, "BYPASS");
        }
        const data = await searchGames(q, limit, customDlUrl);
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/game" || route === "/info" || route === "/dl" || route === "/download") {
        const q = (url.searchParams.get("q") || url.searchParams.get("name") || "").trim();
        const steamAppId = (
          url.searchParams.get("steamAppId") ||
          url.searchParams.get("appid") ||
          ""
        ).trim();
        if (!q && !steamAppId) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q' or 'steamAppId' is required" },
            400,
            "BYPASS"
          );
        }
        const data = await getGameFullInfo({ query: q, steamAppId, customDlUrl });
        const resp = jsonRes(data, data.ok ? 200 : 404, "MISS");
        if (data.ok && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
        return resp;
      }

      if (route === "/screenshots" || route === "/ss") {
        const q = (url.searchParams.get("q") || url.searchParams.get("name") || "").trim();
        const steamAppId = (
          url.searchParams.get("steamAppId") ||
          url.searchParams.get("appid") ||
          ""
        ).trim();
        if (!q && !steamAppId) {
          return jsonRes(
            { ok: false, error: "Query parameter 'q' or 'steamAppId' is required" },
            400,
            "BYPASS"
          );
        }
        const info = await getGameFullInfo({ query: q, steamAppId, customDlUrl });
        if (!info.ok) {
          return jsonRes(info, 404, "MISS");
        }
        const payload = {
          ok: true,
          title: info.title,
          rating: info.rating,
          metacritic: info.metacritic,
          image: info.image,
          dl: info.dl,
          download: info.download,
          downloads: info.downloads,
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
