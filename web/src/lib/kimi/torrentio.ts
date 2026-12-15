import { MediaCategory, RawScrapedItem } from "./types";
import { parseSizeToBytes } from "./releaseParser";

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const TORRENTIO_BASE = "https://torrentio.strem.fun";

const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
];

export interface CinemetaItem {
  id: string; // IMDb ID e.g. tt15239678
  type: "movie" | "series";
  name: string;
  poster?: string;
  background?: string;
  imdbRating?: string;
  releaseInfo?: string;
  genres?: string[];
}

interface TorrentioStream {
  name?: string;
  title?: string;
  infoHash?: string;
  fileIdx?: number;
}

/**
 * Fetches trending or search results from Stremio Cinemeta JSON catalog.
 */
export async function fetchCinemetaCatalog(
  category: "movie" | "tv",
  query?: string
): Promise<CinemetaItem[]> {
  const cmType = category === "movie" ? "movie" : "series";
  const url = query?.trim()
    ? `${CINEMETA_BASE}/catalog/${cmType}/top/search=${encodeURIComponent(query.trim())}.json`
    : `${CINEMETA_BASE}/catalog/${cmType}/top.json`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const json = (await res.json()) as { metas?: CinemetaItem[] };
    return Array.isArray(json.metas) ? json.metas : [];
  } catch {
    return [];
  }
}

/**
 * Queries Torrentio JSON API by IMDb ID (and optional season/episode) for ready-to-use infoHashes.
 */
export async function fetchTorrentioStreams(params: {
  imdbId: string;
  category: MediaCategory;
  season?: number;
  episode?: number;
  titleHint?: string;
}): Promise<RawScrapedItem[]> {
  const { imdbId, category, season, episode, titleHint } = params;
  if (!imdbId || !imdbId.startsWith("tt")) return [];

  const streamType = category === "movie" ? "movie" : "series";
  const idPart =
    streamType === "series"
      ? `${imdbId}:${season ?? 1}:${episode ?? 1}`
      : imdbId;

  const url = `${TORRENTIO_BASE}/stream/${streamType}/${idPart}.json`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6500),
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { streams?: TorrentioStream[] };
    if (!Array.isArray(json.streams)) return [];

    const tr = TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join("");
    return json.streams
      .filter((s) => Boolean(s.infoHash))
      .map((s) => {
        const rawBlock = s.title || s.name || titleHint || imdbId;
        const firstLine = rawBlock.split("\n")[0].trim();
        const seedMatch = rawBlock.match(/👤\s*(\d+)/);
        const sizeMatch = rawBlock.match(/💾\s*([\d.]+\s*(?:GB|MB|GiB|MiB|TB))/i);
        const resMatch = (s.name || "").match(/(2160p|4k|1080p|720p|480p)/i);

        const seeders = seedMatch ? parseInt(seedMatch[1], 10) : 0;
        const size = sizeMatch ? sizeMatch[1] : "Unknown";
        const displayTitle = resMatch && !firstLine.toLowerCase().includes(resMatch[1].toLowerCase())
          ? `${firstLine} ${resMatch[1]}`
          : firstLine;

        return {
          site: "ext",
          rawTitle: displayTitle,
          category,
          magnet: `magnet:?xt=urn:btih:${s.infoHash}&dn=${encodeURIComponent(firstLine)}${tr}`,
          size,
          sizeBytes: parseSizeToBytes(size),
          seeders,
          leechers: 0,
          publishedAt: new Date().toISOString(),
        } satisfies RawScrapedItem;
      });
  } catch {
    return [];
  }
}
