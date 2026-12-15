import { CategorizedFeedsResponse, MediaCategory, OrganizedMediaItem, RawScrapedItem, TorrentSource } from "../types.js";
import { scrapeNyaa } from "../scraper/sources/nyaa.js";
import { scrapeExt } from "../scraper/sources/ext.js";
import { scrapeApibay } from "../scraper/sources/apibay.js";
import { scrape1337x } from "../scraper/sources/1337x.js";
import { buildCategorizedBuckets, deduplicateAndOrganize } from "./organizer.js";

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const TMDB_API_KEY = process.env.TMDB_API_KEY || "f5e16a3f93c82c42a3a7026d8a2e62e1";

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const feedCache = new Map<string, CacheEntry<CategorizedFeedsResponse>>();
const posterCache = new Map<string, { poster?: string; backdrop?: string; tmdbId?: number; malId?: number; score?: number | string }>();

/**
 * Fetches and caches categorized, deduplicated feeds from nyaa.si and ext.to for a given media category.
 */
export async function getCategorizedFeed(category: MediaCategory, forceRefresh = false): Promise<CategorizedFeedsResponse> {
  const cached = feedCache.get(category);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const jobs: Promise<RawScrapedItem[]>[] = [];

  if (category === "anime") {
    jobs.push(
      scrapeNyaa({ category: "anime", sort: "seeders", limit: 35 }).catch(() => []),
      scrapeNyaa({ category: "anime", sort: "id", limit: 30 }).catch(() => []),
      scrape1337x({ category: "anime", limit: 15 }).catch(() => []),
      scrapeExt({ category: "anime", mode: "trending", limit: 25 }).catch(() => [])
    );
  } else {
    jobs.push(
      scrapeExt({ category, mode: "trending", limit: 35 }).catch(() => []),
      scrapeExt({ category, mode: "latest", limit: 30 }).catch(() => []),
      scrapeApibay({ category, mode: "trending", limit: 35 }).catch(() => []),
      scrape1337x({ category, limit: 15 }).catch(() => [])
    );
  }

  const results = await Promise.all(jobs);
  const combinedRaw = results.flat();
  const organized = deduplicateAndOrganize(combinedRaw, category);

  // Enrich top 18 items with poster metadata asynchronously
  await enrichWithPosters(organized.slice(0, 18), category);

  const response = buildCategorizedBuckets(organized, category);
  feedCache.set(category, { data: response, expiresAt: Date.now() + CACHE_TTL_MS });
  return response;
}

/**
 * Searches nyaa.si and ext.to across a specific category or all categories, returning deduplicated & arranged results.
 */
export async function searchOrganizedMedia(
  query: string,
  category: MediaCategory | "all" = "all"
): Promise<OrganizedMediaItem[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const categories: MediaCategory[] = category === "all" ? ["anime", "movie", "tv"] : [category];

  const tasks: Promise<RawScrapedItem[]>[] = [];
  for (const cat of categories) {
    if (cat === "anime") {
      tasks.push(scrapeNyaa({ query: cleanQuery, category: "anime", sort: "seeders", limit: 25 }).catch(() => []));
    } else {
      tasks.push(scrapeApibay({ query: cleanQuery, category: cat, mode: "search", limit: 25 }).catch(() => []));
    }
    tasks.push(scrape1337x({ query: cleanQuery, category: cat, limit: 15 }).catch(() => []));
    tasks.push(scrapeExt({ query: cleanQuery, category: cat, mode: "search", limit: 25 }).catch(() => []));
  }

  const raw = (await Promise.all(tasks)).flat();
  console.log(`[kimi-search] q="${cleanQuery}" cat=${category} raw=${raw.length}`);
  const organized = deduplicateAndOrganize(raw, category === "all" ? undefined : category);
  await enrichWithPosters(organized.slice(0, 12), category === "all" ? "movie" : category);
  return organized;
}

/**
 * Finds ranked torrent sources for a specific movie, TV episode, or anime episode.
 */
export async function findSourcesForTitle(params: {
  title: string;
  category: MediaCategory;
  season?: number;
  episode?: number;
}): Promise<TorrentSource[]> {
  const { title, category, season, episode } = params;
  const searchTerms = [title];

  if (category === "tv" && season !== undefined && episode !== undefined) {
    const s = String(season).padStart(2, "0");
    const e = String(episode).padStart(2, "0");
    searchTerms[0] = `${title} S${s}E${e}`;
  } else if (category === "anime" && episode !== undefined) {
    const e = String(episode).padStart(2, "0");
    searchTerms[0] = `${title} ${e}`;
  }

  const organized = await searchOrganizedMedia(searchTerms[0], category);
  const allSources = organized.flatMap((item) => item.sources);

  // If episode-specific search returned nothing, fall back to title-only (e.g. season packs)
  if (allSources.length === 0 && searchTerms[0] !== title) {
    const fallback = await searchOrganizedMedia(title, category);
    return fallback.flatMap((item) => item.sources).slice(0, 25);
  }

  return allSources.sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders).slice(0, 25);
}

async function enrichWithPosters(items: OrganizedMediaItem[], fallbackCategory: MediaCategory): Promise<void> {
  await Promise.all(
    items.map(async (item) => {
      const cat = item.category || fallbackCategory;
      const cacheKey = `${cat}:${item.title.toLowerCase()}`;
      const cached = posterCache.get(cacheKey);
      if (cached) {
        Object.assign(item, cached);
        return;
      }

      try {
        if (cat === "anime") {
          const res = await fetch(
            `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(item.title)}&limit=1`,
            { signal: AbortSignal.timeout(3500) }
          );
          if (res.ok) {
            const json = (await res.json()) as { data?: Array<{ mal_id: number; score?: number; images?: { jpg?: { large_image_url?: string } } }> };
            const match = json.data?.[0];
            if (match) {
              const meta = {
                malId: match.mal_id,
                poster: match.images?.jpg?.large_image_url,
                score: match.score,
              };
              posterCache.set(cacheKey, meta);
              Object.assign(item, meta);
            }
          }
        } else {
          const endpoint = cat === "movie" ? "movie" : "tv";
          let matched = false;
          try {
            const res = await fetch(
              `https://api.themoviedb.org/3/search/${endpoint}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(item.title)}`,
              { signal: AbortSignal.timeout(2500) }
            );
            if (res.ok) {
              const json = (await res.json()) as {
                results?: Array<{ id: number; poster_path?: string; backdrop_path?: string; vote_average?: number }>;
              };
              const match = json.results?.[0];
              if (match) {
                const meta = {
                  tmdbId: match.id,
                  poster: match.poster_path ? `https://image.tmdb.org/t/p/w500${match.poster_path}` : undefined,
                  backdrop: match.backdrop_path ? `https://image.tmdb.org/t/p/w1280${match.backdrop_path}` : undefined,
                  score: match.vote_average ? Math.round(match.vote_average * 10) / 10 : undefined,
                };
                posterCache.set(cacheKey, meta);
                Object.assign(item, meta);
                matched = true;
              }
            }
          } catch {
            // TMDB blocked/timed out — fall back to Stremio Cinemeta
          }

          if (!matched) {
            const cmType = cat === "movie" ? "movie" : "series";
            const cmRes = await fetch(
              `https://v3-cinemeta.strem.io/catalog/${cmType}/top/search=${encodeURIComponent(item.title)}.json`,
              { signal: AbortSignal.timeout(3500) }
            );
            if (cmRes.ok) {
              const cmJson = (await cmRes.json()) as {
                metas?: Array<{ poster?: string; background?: string; imdbRating?: string }>;
              };
              const cm = cmJson.metas?.[0];
              if (cm) {
                const meta = {
                  poster: cm.poster,
                  backdrop: cm.background,
                  score: cm.imdbRating,
                };
                posterCache.set(cacheKey, meta);
                Object.assign(item, meta);
              }
            }
          }
        }
      } catch {
        // Non-fatal metadata enrichment failure
      }
    })
  );
}
