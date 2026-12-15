import { MediaCategory, RawScrapedItem } from "../../types.js";

const APIBAY_BASE = "https://apibay.org";

const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.bittor.pw:1337/announce",
];

interface ApibayEntry {
  id: string;
  name: string;
  info_hash: string;
  leechers: string;
  seeders: string;
  size: string;
  added: string;
  category: string;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** idx).toFixed(2)} ${units[idx]}`;
}

function buildMagnet(infoHash: string, name: string): string {
  const tr = TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join("");
  return `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(name)}${tr}`;
}

/**
 * Scrapes apibay.org JSON API for Movies and TV Series (trending top100 or search).
 */
export async function scrapeApibay(options: {
  query?: string;
  category: MediaCategory;
  mode?: "trending" | "latest" | "search";
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const limit = options.limit ?? 35;
  const catCode = options.category === "movie" ? "201" : options.category === "tv" ? "205" : "200";

  let url = `${APIBAY_BASE}/precompiled/data_top100_${catCode}.json`;
  if (options.query?.trim()) {
    url = `${APIBAY_BASE}/q.php?q=${encodeURIComponent(options.query.trim())}&cat=${catCode}`;
  }

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as ApibayEntry[];
    if (!Array.isArray(data)) return [];

    return data
      .filter((item) => item.info_hash && item.info_hash !== "0000000000000000000000000000000000000000")
      .slice(0, limit)
      .map((item) => {
        const sizeBytes = parseInt(item.size, 10) || 0;
        const addedSec = parseInt(item.added, 10);
        const publishedAt = Number.isFinite(addedSec)
          ? new Date(addedSec * 1000).toISOString()
          : new Date().toISOString();

        return {
          site: "piratebay",
          rawTitle: item.name,
          category: options.category,
          magnet: buildMagnet(item.info_hash, item.name),
          size: formatBytes(sizeBytes),
          sizeBytes,
          seeders: parseInt(item.seeders, 10) || 0,
          leechers: parseInt(item.leechers, 10) || 0,
          publishedAt,
        };
      });
  } catch {
    return [];
  }
}
