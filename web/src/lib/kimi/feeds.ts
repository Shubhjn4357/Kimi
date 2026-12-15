import { CategorizedFeedsResponse, MediaCategory, OrganizedMediaItem, RawScrapedItem, TorrentSource } from "./types";
import { scrape1337xEdge, scrapeApibayEdge, scrapeExtEdge, scrapeNyaaEdge } from "./sources";
import { searchKayoanime } from "./kayoanime";
import { fetchCinemetaCatalog, fetchTorrentioStreams, fetchYtsMovies } from "./torrentio";
import { buildCategorizedBuckets, deduplicateAndOrganize } from "./organizer";

const CACHE_TTL_MS = 10 * 60 * 1000;
const feedCache = new Map<string, { data: CategorizedFeedsResponse; expiresAt: number }>();

export async function getCategorizedFeedEdge(
  category: MediaCategory,
  forceRefresh = false
): Promise<CategorizedFeedsResponse> {
  const cached = feedCache.get(category);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const jobs: Promise<RawScrapedItem[]>[] = [];
  if (category === "anime") {
    jobs.push(
      scrapeNyaaEdge({ category: "anime", sort: "seeders", limit: 35 }),
      scrapeNyaaEdge({ category: "anime", sort: "id", limit: 25 }),
      scrape1337xEdge({ category: "anime", limit: 12 }),
      scrapeExtEdge({ category: "anime", mode: "trending", limit: 20 })
    );
  } else {
    // Primary JSON feeds: Cinemeta -> Torrentio + PirateBay (apibay.org)
    const cinemetaTop = await fetchCinemetaCatalog(category);
    const topIds = cinemetaTop.slice(0, 6);
    jobs.push(
      ...topIds.map((m) =>
        fetchTorrentioStreams({
          imdbId: m.id,
          category,
          season: 1,
          episode: 1,
          titleHint: m.name,
        })
      ),
      scrapeApibayEdge({ category, limit: 35 }),
      ...(category === "movie" ? [fetchYtsMovies(undefined, 20)] : []),
      scrape1337xEdge({ category, limit: 12 }),
      scrapeExtEdge({ category, mode: "trending", limit: 20 })
    );
  }

  const raw = (await Promise.all(jobs)).flat();
  const organized = deduplicateAndOrganize(raw, category);
  await enrichPostersEdge(organized.slice(0, 16), category);

  const response = buildCategorizedBuckets(organized, category);
  feedCache.set(category, { data: response, expiresAt: Date.now() + CACHE_TTL_MS });
  return response;
}

export async function searchOrganizedMediaEdge(
  query: string,
  category: MediaCategory | "all" = "all"
): Promise<OrganizedMediaItem[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const categories: MediaCategory[] = category === "all" ? ["anime", "movie", "tv"] : [category];
  const tasks: Promise<RawScrapedItem[]>[] = [];

  for (const cat of categories) {
    if (cat === "anime") {
      tasks.push(scrapeNyaaEdge({ query: cleanQuery, category: "anime", sort: "seeders", limit: 25 }));
      tasks.push(searchKayoanime(cleanQuery, 6));
    } else {
      // Search Cinemeta for IMDb ID -> fetch Torrentio streams in JSON, plus PirateBay JSON
      tasks.push(
        fetchCinemetaCatalog(cat, cleanQuery).then(async (metas) => {
          const top = metas.slice(0, 3);
          const streams = await Promise.all(
            top.map((m) =>
              fetchTorrentioStreams({
                imdbId: m.id,
                category: cat,
                season: 1,
                episode: 1,
                titleHint: m.name,
              })
            )
          );
          return streams.flat();
        })
      );
      tasks.push(scrapeApibayEdge({ query: cleanQuery, category: cat, limit: 25 }));
      if (cat === "movie") {
        tasks.push(fetchYtsMovies(cleanQuery, 15));
      }
    }
    tasks.push(scrape1337xEdge({ query: cleanQuery, category: cat, limit: 10 }));
    tasks.push(scrapeExtEdge({ query: cleanQuery, category: cat, mode: "search", limit: 20 }));
  }

  const raw = (await Promise.all(tasks)).flat();
  const organized = deduplicateAndOrganize(raw, category === "all" ? undefined : category);
  await enrichPostersEdge(organized.slice(0, 12), category === "all" ? "movie" : category);
  return organized;
}

export async function findSourcesForTitleEdge(params: {
  title: string;
  category: MediaCategory;
  season?: number;
  episode?: number;
  audio?: "sub" | "dub";
}): Promise<TorrentSource[]> {
  const { title, category, season, episode, audio } = params;

  const extraTorrentio: Promise<RawScrapedItem[]> =
    category === "movie" || category === "tv"
      ? fetchCinemetaCatalog(category, title).then(async (metas) => {
          const best = metas[0];
          if (!best) return [];
          return fetchTorrentioStreams({
            imdbId: best.id,
            category,
            season,
            episode,
            titleHint: best.name,
          });
        })
      : searchKayoanime(title, 6);

  let query = title;
  if (category === "tv" && season !== undefined && episode !== undefined) {
    query = `${title} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
  } else if (category === "anime" && episode !== undefined) {
    query = `${title} ${String(episode).padStart(2, "0")}`;
  }

  const [torrentioRaw, organized] = await Promise.all([
    extraTorrentio,
    searchOrganizedMediaEdge(query, category),
  ]);

  const combined = [
    ...deduplicateAndOrganize(torrentioRaw, category).flatMap((i) => i.sources),
    ...organized.flatMap((i) => i.sources),
  ];

  if (combined.length === 0 && query !== title) {
    const fallback = await searchOrganizedMediaEdge(title, category);
    return fallback
      .flatMap((i) => i.sources)
      .sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders)
      .slice(0, 25);
  }

  const filtered = audio
    ? combined.filter((s) =>
        audio === "dub"
          ? s.parsed.audioType === "dub" || s.parsed.audioType === "dual"
          : s.parsed.audioType === "sub" || s.parsed.audioType === "dual"
      )
    : combined;

  const pool = filtered.length > 0 ? filtered : combined;
  return pool.sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders).slice(0, 25);
}

async function enrichPostersEdge(items: OrganizedMediaItem[], fallbackCat: MediaCategory): Promise<void> {
  const tmdbKey = process.env.TMDB_API_KEY || "4e44d9029b1270a757cddc766a1bcb63";
  await Promise.all(
    items.map(async (item) => {
      const cat = item.category || fallbackCat;
      try {
        if (cat === "anime") {
          const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(item.title)}&limit=1`, {
            signal: AbortSignal.timeout(3000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              data?: Array<{ mal_id: number; score?: number; images?: { jpg?: { large_image_url?: string } } }>;
            };
            const m = json.data?.[0];
            if (m) {
              item.malId = m.mal_id;
              item.poster = m.images?.jpg?.large_image_url;
              item.score = m.score;
            }
          }
        } else {
          const endpoint = cat === "movie" ? "movie" : "tv";
          let matched = false;
          try {
            const res = await fetch(
              `https://api.themoviedb.org/3/search/${endpoint}?api_key=${tmdbKey}&query=${encodeURIComponent(item.title)}`,
              { signal: AbortSignal.timeout(2500) }
            );
            if (res.ok) {
              const json = (await res.json()) as {
                results?: Array<{ id: number; poster_path?: string; backdrop_path?: string; vote_average?: number }>;
              };
              const m = json.results?.[0];
              if (m) {
                item.tmdbId = m.id;
                item.poster = m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : undefined;
                item.backdrop = m.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : undefined;
                item.score = m.vote_average ? Math.round(m.vote_average * 10) / 10 : undefined;
                matched = true;
              }
            }
          } catch {
            // Fall through to Cinemeta
          }
          if (!matched) {
            const cm = (await fetchCinemetaCatalog(cat, item.title))[0];
            if (cm) {
              item.poster = cm.poster;
              item.backdrop = cm.background;
              item.score = cm.imdbRating;
            }
          }
        }
      } catch {
        // Non-fatal
      }
    })
  );
}
