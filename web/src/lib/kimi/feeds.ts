import { CategorizedFeedsResponse, MediaCategory, OrganizedMediaItem, RawScrapedItem, TorrentSource } from "./types";
import { scrape1337xEdge, scrapeApibayEdge, scrapeExtEdge, scrapeNyaaEdge } from "./sources";
import { searchKayoanime } from "./kayoanime";
import { fetchKimiDirectSources } from "./kimiDirect";
import { fetchAnikotoCatalog } from "./anikoto";
import { fetchCinemetaCatalog, fetchTorrentioStreams } from "./torrentio";
import { buildCategorizedBuckets, deduplicateAndOrganize, mergeSimilarByMetadata } from "./organizer";
import {
  checkSourceLinksHealth,
  FEED_TTL_MS,
  getCachedFeedFromDb,
  getCachedSourcesFromDb,
  markMediaHealthInDb,
  saveFeedToDb,
  saveSourcesToDb,
} from "./db";

const feedCache = new Map<string, { data: CategorizedFeedsResponse; expiresAt: number }>();
const metaCache = new Map<string, Partial<OrganizedMediaItem>>();

export async function getCategorizedFeedEdge(
  category: MediaCategory,
  forceRefresh = false,
  page = 1
): Promise<CategorizedFeedsResponse> {
  const safePage = Math.max(1, page);
  const cacheKey = `${category}:p${safePage}`;
  const cached = feedCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (!forceRefresh && safePage === 1) {
    const dbCached = await getCachedFeedFromDb(category);
    if (dbCached && !dbCached.expired && dbCached.data.items.length >= 12) {
      feedCache.set(cacheKey, { data: dbCached.data, expiresAt: Date.now() + FEED_TTL_MS });
      return dbCached.data;
    }
  }

  const jobs: Promise<RawScrapedItem[]>[] = [];
  if (category === "anime") {
    const [nyaaSeed, nyaaId, apibayAnime, x1337, extT, aniUpd, aniPop] = await Promise.all([
      scrapeNyaaEdge({ category: "anime", sort: "seeders", limit: 35 }),
      scrapeNyaaEdge({ category: "anime", sort: "id", limit: 25 }),
      scrapeApibayEdge({ category: "anime", limit: 25 }),
      scrape1337xEdge({ category: "anime", limit: 12 }),
      scrapeExtEdge({ category: "anime", mode: "trending", limit: 20 }),
      fetchAnikotoCatalog("updated", safePage).catch(() => ({ items: [] })),
      fetchAnikotoCatalog("popular", safePage).catch(() => ({ items: [] })),
    ]);

    const anikotoRaw: RawScrapedItem[] = [...aniUpd.items, ...aniPop.items].map((c) => ({
      site: "kimi",
      rawTitle: `${c.title} 1080p ${c.dubCount > 0 ? "Dual Audio" : "Eng Sub"}`,
      category: "anime",
      pageUrl: `https://anikoto.cz${c.watchPath}`,
      size: c.subCount ? `${c.subCount} Eps` : "Stream",
      sizeBytes: 0,
      seeders: 500,
      leechers: 0,
      publishedAt: new Date().toISOString(),
    }));

    jobs.push(Promise.resolve([...nyaaSeed, ...nyaaId, ...apibayAnime, ...x1337, ...extT, ...anikotoRaw]));
  } else {
    const cinemetaTop = await fetchCinemetaCatalog(category);
    const startIdx = ((safePage - 1) * 8) % Math.max(1, cinemetaTop.length);
    const topIds = cinemetaTop.slice(startIdx, startIdx + 8);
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
      ...(category === "movie" ? [fetchYtsMoviesSafe(25)] : []),
      scrape1337xEdge({ category, limit: 12 }),
      scrapeExtEdge({ category, mode: safePage % 2 === 0 ? "latest" : "trending", limit: 25 })
    );
  }

  const raw = (await Promise.all(jobs)).flat();
  const organized = deduplicateAndOrganize(raw, category);
  await enrichPostersEdge(organized.slice(0, 48), category);
  const merged = mergeSimilarByMetadata(organized);
  const matchedOnly = merged.filter((i) => Boolean(i.poster));
  const unmatched = merged.filter((i) => !i.poster);
  const finalItems =
    matchedOnly.length >= 18
      ? matchedOnly
      : [...matchedOnly, ...unmatched].slice(0, 48);

  const response = buildCategorizedBuckets(finalItems, category);
  if (finalItems.length > 0) {
    feedCache.set(cacheKey, { data: response, expiresAt: Date.now() + FEED_TTL_MS });
    if (safePage === 1) {
      await saveFeedToDb(category, response);
    }
  }
  return response;
}

async function fetchYtsMoviesSafe(limit: number): Promise<RawScrapedItem[]> {
  const { fetchYtsMovies } = await import("./torrentio");
  return fetchYtsMovies(undefined, limit);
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
        const { fetchYtsMovies } = await import("./torrentio");
        tasks.push(fetchYtsMovies(cleanQuery, 15));
      }
    }
    tasks.push(scrape1337xEdge({ query: cleanQuery, category: cat, limit: 10 }));
    tasks.push(scrapeExtEdge({ query: cleanQuery, category: cat, mode: "search", limit: 20 }));
  }

  const raw = (await Promise.all(tasks)).flat();
  const organized = deduplicateAndOrganize(raw, category === "all" ? undefined : category);
  await enrichPostersEdge(organized.slice(0, 18), category === "all" ? "movie" : category);
  return mergeSimilarByMetadata(organized);
}

export async function findSourcesForTitleEdge(params: {
  title: string;
  category: MediaCategory;
  season?: number;
  episode?: number;
  audio?: "sub" | "dub";
  forceRefresh?: boolean;
  verifyLinks?: boolean;
}): Promise<TorrentSource[]> {
  const { title, category, season, episode, audio, forceRefresh, verifyLinks } = params;
  const cacheKey = `${category}:${title.trim().toLowerCase()}:s${season ?? ""}:e${episode ?? ""}:${audio ?? ""}`;

  if (!forceRefresh) {
    const dbCached = await getCachedSourcesFromDb(cacheKey);
    if (dbCached && !dbCached.expired && dbCached.isHealthy && dbCached.sources.length > 0) {
      if (!verifyLinks) {
        return dbCached.sources;
      }
      const healthy = await checkSourceLinksHealth(dbCached.sources);
      if (healthy) {
        return dbCached.sources;
      }
      await markMediaHealthInDb(cacheKey, false);
    }
  }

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

  const [torrentioRaw, kimiDirectRaw, organized] = await Promise.all([
    extraTorrentio,
    fetchKimiDirectSources({ title, category, season, episode }),
    searchOrganizedMediaEdge(query, category),
  ]);

  const directSources = deduplicateAndOrganize(kimiDirectRaw, category).flatMap((i) => i.sources);
  const torrentSources = [
    ...deduplicateAndOrganize(torrentioRaw, category).flatMap((i) => i.sources),
    ...organized.flatMap((i) => i.sources),
  ];
  const combined = [...directSources, ...torrentSources];

  const filtered = audio
    ? combined.filter((s) =>
        audio === "dub"
          ? s.parsed.audioType === "dub" || s.parsed.audioType === "dual"
          : s.parsed.audioType === "sub" || s.parsed.audioType === "dual"
      )
    : combined;

  const pool = filtered.length > 0 ? filtered : combined;
  let finalSources: TorrentSource[];
  if (pool.length === 0 && query !== title) {
    const fallback = await searchOrganizedMediaEdge(title, category);
    finalSources = fallback
      .flatMap((i) => i.sources)
      .sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders)
      .slice(0, 25);
  } else {
    const sortedTorrents = torrentSources
      .filter((s) => pool.includes(s))
      .sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders);
    const sortedDirect = directSources
      .filter((s) => pool.includes(s))
      .sort((a, b) => b.qualityScore - a.qualityScore);
    finalSources = [...sortedDirect.slice(0, 6), ...sortedTorrents].slice(0, 25);
  }

  if (finalSources.length > 0) {
    await saveSourcesToDb({ cacheKey, category, title, sources: finalSources });
  }
  return finalSources;
}

async function enrichPostersEdge(items: OrganizedMediaItem[], fallbackCat: MediaCategory): Promise<void> {
  const tmdbKey = process.env.TMDB_API_KEY || "4e44d9029b1270a757cddc766a1bcb63";
  await Promise.all(
    items.map(async (item) => {
      const cat = item.category || fallbackCat;
      const cacheKey = `${cat}:${item.title.toLowerCase()}`;
      const cached = metaCache.get(cacheKey);
      if (cached) {
        Object.assign(item, cached);
        return;
      }

      try {
        if (cat === "anime") {
          const candidates = buildSearchCandidates(item.title);
          for (const candidate of candidates) {
            const gqlRes = await fetch("https://graphql.anilist.co", {
              method: "POST",
              signal: AbortSignal.timeout(3500),
              headers: { "Content-Type": "application/json", Accept: "application/json" },
              body: JSON.stringify({
                query: `query ($search: String) {
                  Media(search: $search, type: ANIME) {
                    id
                    idMal
                    title { english romaji }
                    description(asHtml: false)
                    averageScore
                    genres
                    coverImage { extraLarge large }
                    bannerImage
                  }
                }`,
                variables: { search: candidate },
              }),
            });
            if (!gqlRes.ok) continue;
            const gql = (await gqlRes.json()) as {
              data?: {
                Media?: {
                  id: number;
                  idMal?: number;
                  title?: { english?: string; romaji?: string };
                  description?: string;
                  averageScore?: number;
                  genres?: string[];
                  coverImage?: { extraLarge?: string; large?: string };
                  bannerImage?: string;
                };
              };
            };
            const m = gql.data?.Media;
            if (m) {
              const meta: Partial<OrganizedMediaItem> = {
                anilistId: m.id,
                malId: m.idMal,
                title: m.title?.english || m.title?.romaji || item.title,
                poster: m.coverImage?.extraLarge || m.coverImage?.large,
                backdrop: m.bannerImage,
                score: m.averageScore ? (m.averageScore / 10).toFixed(1) : undefined,
                synopsis: m.description?.replace(/<[^>]+>/g, "").trim(),
                genres: m.genres,
              };
              metaCache.set(cacheKey, meta);
              Object.assign(item, meta);
              return;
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
                results?: Array<{
                  id: number;
                  title?: string;
                  name?: string;
                  overview?: string;
                  poster_path?: string;
                  backdrop_path?: string;
                  vote_average?: number;
                }>;
              };
              const m = json.results?.[0];
              if (m) {
                const meta: Partial<OrganizedMediaItem> = {
                  tmdbId: m.id,
                  title: m.title || m.name || item.title,
                  poster: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : undefined,
                  backdrop: m.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : undefined,
                  score: m.vote_average ? Math.round(m.vote_average * 10) / 10 : undefined,
                  synopsis: m.overview,
                };
                metaCache.set(cacheKey, meta);
                Object.assign(item, meta);
                matched = true;
              }
            }
          } catch {
            // Fall through to Cinemeta
          }
          if (!matched) {
            const cm = (await fetchCinemetaCatalog(cat, item.title))[0];
            if (cm) {
              const meta: Partial<OrganizedMediaItem> = {
                imdbId: cm.id,
                title: cm.name || item.title,
                poster: cm.poster,
                backdrop: cm.background,
                score: cm.imdbRating,
                genres: cm.genres,
              };
              metaCache.set(cacheKey, meta);
              Object.assign(item, meta);
            }
          }
        }
      } catch {
        // Non-fatal
      }
    })
  );
}

function buildSearchCandidates(title: string): string[] {
  const cleaned = title.replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
  const words = cleaned.split(" ").filter(Boolean);
  const candidates = [cleaned];
  if (words.length > 4) candidates.push(words.slice(0, 4).join(" "));
  if (words.length > 2) candidates.push(words.slice(0, 2).join(" "));
  return Array.from(new Set(candidates)).filter((c) => c.length >= 2);
}
