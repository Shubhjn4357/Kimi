import { AnimeProp } from "../components/ui/AnimeCard";
import { cachedFetch } from "../utils/apiCache";

export type KimiCategory = "anime" | "movie" | "tv";
export type AppClientType = "android" | "web" | "agent";

export function getBackendBaseUrl(): string {
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem("kimi_backend_url") : null;
  return (stored ?? process.env.NEXT_PUBLIC_BACKEND_URL ?? "").trim().replace(/\/$/, "");
}

export function getKimiApiKey(): string {
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem("kimi_api_key") : null;
  return (stored ?? process.env.NEXT_PUBLIC_KIMI_API_KEY ?? "").trim();
}

export function buildKimiUrl(path: string): string {
  return `${getBackendBaseUrl()}${path}`;
}

export function kimiHeaders(): HeadersInit {
  const key = getKimiApiKey();
  return key ? { "X-Kimi-Key": key } : {};
}

export interface KimiParsedRelease {
  cleanTitle: string;
  canonicalKey: string;
  year?: number;
  season?: number;
  episode?: number;
  episodeRange?: string;
  resolution: string;
  source: string;
  codec: string;
  audioType: "sub" | "dub" | "dual" | "raw";
  releaseGroup?: string;
  isBatch: boolean;
}

export interface KimiTorrentSource {
  id: string;
  site: "nyaa" | "ext" | "1337x" | "piratebay" | "kayoanime";
  rawTitle: string;
  parsed: KimiParsedRelease;
  magnet?: string;
  downloadUrl?: string;
  torrentUrl?: string;
  pageUrl?: string;
  infoHash?: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  publishedAt: string;
  qualityScore: number;
}

export interface KimiOrganizedItem {
  id: string;
  canonicalKey: string;
  title: string;
  category: KimiCategory;
  year?: number;
  tmdbId?: number;
  malId?: number;
  anilistId?: number;
  imdbId?: string;
  poster?: string;
  backdrop?: string;
  score?: number | string;
  synopsis?: string;
  genres?: string[];
  bestQuality: string;
  totalSeeders: number;
  sourceCount: number;
  sites: ("nyaa" | "ext" | "1337x" | "piratebay" | "kayoanime")[];
  sources: KimiTorrentSource[];
  latestAt: string;
}

export interface KimiCategorizedFeeds {
  category: KimiCategory;
  updatedAt: string;
  items: KimiOrganizedItem[];
  buckets: {
    trending: KimiOrganizedItem[];
    latest: KimiOrganizedItem[];
    uhd4k: KimiOrganizedItem[];
    hd1080p: KimiOrganizedItem[];
    batches: KimiOrganizedItem[];
  };
}

export interface RegisteredApp {
  id: string;
  name: string;
  type: AppClientType;
  secret: string;
  origin?: string;
  apkFingerprint?: string;
  packageName?: string;
  enabled: boolean;
  createdAt: string;
}

export async function fetchKimiFeeds(
  category: KimiCategory,
  refresh = false,
  page = 1
): Promise<KimiCategorizedFeeds | null> {
  const key = `kimi_feeds_${getBackendBaseUrl()}_${category}_p${page}`;
  const fetcher = async () => {
    try {
      const res = await fetch(
        buildKimiUrl(`/api/kimi/feeds/all?category=${category}&page=${page}${refresh ? "&refresh=true" : ""}`),
        { headers: kimiHeaders(), signal: AbortSignal.timeout(12000) }
      );
      if (!res.ok) return null;
      return (await res.json()) as KimiCategorizedFeeds;
    } catch {
      return null;
    }
  };
  return refresh || page > 1 ? fetcher() : cachedFetch(key, fetcher, 5 * 60 * 1000);
}

export async function searchKimiTorrents(
  query: string,
  category: KimiCategory | "all" = "all"
): Promise<KimiOrganizedItem[]> {
  if (!query.trim()) return [];
  try {
    const res = await fetch(
      buildKimiUrl(`/api/kimi/search?q=${encodeURIComponent(query)}&category=${category}`),
      { headers: kimiHeaders() }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { items?: KimiOrganizedItem[] };
    return json.items || [];
  } catch {
    return [];
  }
}

export async function fetchKimiSources(params: {
  title: string;
  category: KimiCategory;
  season?: number;
  episode?: number;
  audio?: "sub" | "dub";
  refresh?: boolean;
}): Promise<KimiTorrentSource[]> {
  try {
    const qs = new URLSearchParams({ title: params.title, category: params.category });
    if (params.season !== undefined) qs.set("season", String(params.season));
    if (params.episode !== undefined) qs.set("episode", String(params.episode));
    if (params.audio) qs.set("audio", params.audio);
    if (params.refresh) qs.set("refresh", "true");
    const res = await fetch(buildKimiUrl(`/api/kimi/sources?${qs.toString()}`), {
      headers: kimiHeaders(),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { sources?: KimiTorrentSource[] };
    return json.sources || [];
  } catch {
    return [];
  }
}

export function getKimiStreamUrl(magnet: string, fileIndex?: number): string {
  const qs = new URLSearchParams({ magnet });
  if (fileIndex !== undefined) qs.set("file", String(fileIndex));
  const key = getKimiApiKey();
  if (key) qs.set("key", key);
  return buildKimiUrl(`/api/kimi/stream?${qs.toString()}`);
}

export function getKimiDownloadUrl(magnet: string, fileIndex?: number): string {
  return `${getKimiStreamUrl(magnet, fileIndex)}&download=1`;
}

export async function fetchRegisteredApps(): Promise<RegisteredApp[]> {
  const res = await fetch(buildKimiUrl("/api/kimi/apps"), { headers: kimiHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { apps?: RegisteredApp[] };
  return json.apps || [];
}

export async function registerExternalApp(payload: {
  name: string;
  type: AppClientType;
  origin?: string;
  apkFingerprint?: string;
  packageName?: string;
}): Promise<RegisteredApp> {
  const res = await fetch(buildKimiUrl("/api/kimi/apps"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...kimiHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { app: RegisteredApp };
  return json.app;
}

export async function toggleExternalApp(id: string, enabled: boolean): Promise<RegisteredApp> {
  const res = await fetch(buildKimiUrl(`/api/kimi/apps/${id}`), {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...kimiHeaders() },
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { app: RegisteredApp };
  return json.app;
}

export async function deleteExternalApp(id: string): Promise<void> {
  const res = await fetch(buildKimiUrl(`/api/kimi/apps/${id}`), {
    method: "DELETE",
    headers: kimiHeaders(),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export interface AnikotoCard {
  slug: string;
  title: string;
  poster: string;
  type: string;
  subCount: number;
  dubCount: number;
  malId?: number;
  score?: string;
  watchPath: string;
}

export interface AnikotoEpisode {
  num: number;
  title: string;
  dataId: string;
  dataIds: string;
  sub: boolean;
  dub: boolean;
  malId?: number;
}

export interface AnikotoServer {
  name: string;
  audio: "sub" | "dub";
  linkId: string;
  embedUrl?: string;
}

export interface AnikotoWatchData {
  slug: string;
  animeId: string;
  malId?: number;
  title: string;
  poster?: string;
  synopsis?: string;
  type?: string;
  status?: string;
  score?: string;
  genres: string[];
  episodes: AnikotoEpisode[];
  activeEpisode: number;
  servers: AnikotoServer[];
}

export async function fetchAnikotoCatalog(
  section: string,
  page = 1
): Promise<{ section: string; page: number; count: number; items: AnikotoCard[] }> {
  try {
    const res = await fetch(
      buildKimiUrl(`/api/kimi/anikoto/catalog?section=${encodeURIComponent(section)}&page=${page}`),
      { headers: kimiHeaders(), signal: AbortSignal.timeout(12000) }
    );
    if (!res.ok) return { section, page, count: 0, items: [] };
    return (await res.json()) as { section: string; page: number; count: number; items: AnikotoCard[] };
  } catch {
    return { section, page, count: 0, items: [] };
  }
}

export async function fetchAnikotoWatch(params: {
  slug?: string;
  title?: string;
  ep?: number;
}): Promise<AnikotoWatchData | null> {
  try {
    const qs = new URLSearchParams();
    if (params.slug) qs.set("slug", params.slug);
    if (params.title) qs.set("title", params.title);
    if (params.ep) qs.set("ep", String(params.ep));
    const res = await fetch(buildKimiUrl(`/api/kimi/anikoto/watch?${qs.toString()}`), {
      headers: kimiHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as AnikotoWatchData;
  } catch {
    return null;
  }
}

export function mapAnikotoCardToProp(card: AnikotoCard): AnimeProp {
  const linkOverride = card.malId
    ? `/anime/${card.malId}`
    : `/title?title=${encodeURIComponent(card.title)}&category=anime&slug=${encodeURIComponent(card.slug)}`;
  const subDub = [
    card.subCount ? `SUB ${card.subCount}` : "",
    card.dubCount ? `DUB ${card.dubCount}` : "",
  ]
    .filter(Boolean)
    .join(" • ");

  return {
    id: card.malId ? String(card.malId) : card.slug,
    title: card.title,
    subtitle: subDub || card.type,
    image: card.poster,
    score: card.score || "N/A",
    type: card.type || "TV",
    mediaType: "anime",
    linkOverride,
  };
}

export function mapKimiItemToCardProp(item: KimiOrganizedItem): AnimeProp {
  let linkOverride: string;

  if (item.category === "movie" && item.tmdbId) {
    linkOverride = `/movie/${item.tmdbId}`;
  } else if (item.category === "tv" && item.tmdbId) {
    linkOverride = `/tv/${item.tmdbId}`;
  } else if (item.category === "anime" && item.malId) {
    linkOverride = `/anime/${item.malId}`;
  } else {
    const qs = new URLSearchParams({
      title: item.title,
      category: item.category,
    });
    if (item.poster) qs.set("poster", item.poster);
    if (item.score) qs.set("score", String(item.score));
    if (item.synopsis) qs.set("synopsis", item.synopsis.slice(0, 400));
    linkOverride = `/title?${qs.toString()}`;
  }

  return {
    id: item.tmdbId ? String(item.tmdbId) : item.malId ? String(item.malId) : item.id,
    title: item.title,
    subtitle: `${item.bestQuality} • ${item.totalSeeders} seeds • ${item.sites.join("+")}`,
    image: item.poster || "",
    score: item.score || "N/A",
    type: item.bestQuality !== "Unknown" ? item.bestQuality : item.category.toUpperCase(),
    mediaType: item.category,
    linkOverride,
    genres: item.genres?.length ? item.genres : [`${item.sourceCount} source${item.sourceCount === 1 ? "" : "s"}`],
  };
}
