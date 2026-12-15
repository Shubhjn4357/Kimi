import { MediaCategory, RawScrapedItem } from "./types";

const KIMI_DIRECT_BASE = "https://h5.aoneroom.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface KimiDirectSearchItem {
  subjectId: string;
  title: string;
  subjectType: number;
  releaseDate?: string;
  imdbRate?: string;
  genre?: string;
  description?: string;
  detailPath: string;
  hasResource?: boolean;
  cover?: { url?: string };
}

interface KimiDirectDownloadItem {
  id: string;
  url: string;
  resolution: number;
  size: string;
}

interface KimiDirectStreamItem {
  id: string;
  url: string;
  resolutions?: string;
  size?: string;
  format?: string;
  codecName?: string;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Unknown";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function buildDirectHeaders(referer?: string): Record<string, string> {
  return {
    "User-Agent": UA,
    Accept: "application/json",
    "Content-Type": "application/json",
    Origin: KIMI_DIRECT_BASE,
    Referer: referer || `${KIMI_DIRECT_BASE}/`,
    "X-Client-Info": JSON.stringify({ timezone: "UTC" }),
  };
}

export async function searchKimiDirect(
  keyword: string,
  category?: MediaCategory,
  limit = 6
): Promise<KimiDirectSearchItem[]> {
  try {
    const subjectType = category === "movie" ? 1 : category === "tv" ? 2 : 0;
    const res = await fetch(`${KIMI_DIRECT_BASE}/wefeed-h5-bff/subject-api/search`, {
      method: "POST",
      signal: AbortSignal.timeout(4500),
      headers: buildDirectHeaders(),
      body: JSON.stringify({ keyword, page: 1, perPage: limit, subjectType }),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { code?: number; data?: { items?: KimiDirectSearchItem[] } };
    return json.data?.items || [];
  } catch {
    return [];
  }
}

/**
 * Fetch direct MP4 stream & multi-resolution download URLs for Kimi Direct.
 */
export async function fetchKimiDirectSources(params: {
  title: string;
  category: MediaCategory;
  season?: number;
  episode?: number;
}): Promise<RawScrapedItem[]> {
  try {
    const cleanTitle = params.title.trim();
    if (!cleanTitle) return [];

    let items = await searchKimiDirect(cleanTitle, params.category, 5);
    if (items.length === 0 && params.category === "anime") {
      items = await searchKimiDirect(cleanTitle, undefined, 5);
    }

    const best =
      items.find((i) => i.hasResource && i.title.toLowerCase() === cleanTitle.toLowerCase()) ||
      items.find((i) => i.hasResource) ||
      items[0];
    if (!best?.subjectId || !best?.detailPath) return [];

    const isSeries = best.subjectType === 2 || params.category === "tv";
    const se = isSeries ? params.season ?? 1 : 0;
    const ep = isSeries ? params.episode ?? 1 : 0;
    const typePath = isSeries ? "/tv/detail" : "/movie/detail";
    const referer = `${KIMI_DIRECT_BASE}/spa/videoPlayPage/movies/${best.detailPath}?id=${best.subjectId}&type=${typePath}`;
    const qs = `subjectId=${encodeURIComponent(best.subjectId)}&se=${se}&ep=${ep}&detail_path=${encodeURIComponent(best.detailPath)}`;

    const [dlRes, playRes] = await Promise.allSettled([
      fetch(`${KIMI_DIRECT_BASE}/wefeed-h5-bff/web/subject/download?${qs}`, {
        signal: AbortSignal.timeout(4500),
        headers: buildDirectHeaders(referer),
      }),
      fetch(`${KIMI_DIRECT_BASE}/wefeed-h5-bff/web/subject/play?${qs}`, {
        signal: AbortSignal.timeout(4500),
        headers: buildDirectHeaders(referer),
      }),
    ]);

    const seenUrls = new Set<string>();
    const results: RawScrapedItem[] = [];
    const now = new Date().toISOString();

    const pushEntry = (url: string, resLabel: string, sizeBytes: number, kind: string) => {
      if (!url || seenUrls.has(url)) return;
      seenUrls.add(url);
      results.push({
        site: "kimi",
        rawTitle: `${best.title} ${isSeries ? `S${String(se).padStart(2, "0")}E${String(ep).padStart(2, "0")} ` : ""}${resLabel}p MP4 (${kind})`,
        category: params.category,
        downloadUrl: url,
        pageUrl: `${KIMI_DIRECT_BASE}/detail/${best.detailPath}`,
        size: formatBytes(sizeBytes),
        sizeBytes,
        seeders: 999,
        leechers: 0,
        publishedAt: now,
      });
    };

    if (dlRes.status === "fulfilled" && dlRes.value.ok) {
      const dlJson = (await dlRes.value.json()) as {
        data?: { downloads?: KimiDirectDownloadItem[] };
      };
      for (const d of dlJson.data?.downloads || []) {
        pushEntry(d.url, String(d.resolution || "720"), Number(d.size || 0), "Direct DDL");
      }
    }

    if (playRes.status === "fulfilled" && playRes.value.ok) {
      const playJson = (await playRes.value.json()) as {
        data?: { streams?: KimiDirectStreamItem[] };
      };
      for (const s of playJson.data?.streams || []) {
        pushEntry(s.url, String(s.resolutions || "1080"), Number(s.size || 0), s.codecName || "MP4 Stream");
      }
    }

    return results;
  } catch {
    return [];
  }
}
