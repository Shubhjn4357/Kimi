import { MediaCategory, RawScrapedItem } from "./types";
import { parseSizeToBytes } from "./releaseParser";

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function extractXmlTag(block: string, tag: string): string {
  const escaped = tag.replace(":", "\\:");
  const m = block.match(new RegExp(`<${escaped}[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : "";
}

const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.bittorpw:1337/announce",
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function safeFetchText(url: string, timeoutMs = 6000): Promise<string> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA },
    });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  }
}

/**
 * Scrapes nyaa.si via HTML table and falls back to nyaa.si RSS XML.
 */
export async function scrapeNyaaEdge(options: {
  query?: string;
  category?: MediaCategory;
  sort?: "seeders" | "id";
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "anime";
  const catCode = category === "anime" ? "1_2" : "4_1";
  const limit = options.limit ?? 30;
  const q = options.query?.trim() || "";

  const html = await safeFetchText(
    `https://nyaa.si/?f=0&c=${catCode}&q=${encodeURIComponent(q)}&s=${options.sort || "seeders"}&o=desc`,
    7000
  );
  if (html) {
    const items: RawScrapedItem[] = [];
    const rowRegex = /<tr[^>]*class="[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRegex.exec(html)) !== null && items.length < limit) {
      const row = rm[1];
      const magnetMatch = row.match(/href="(magnet:\?xt=urn:btih:[^"]+)"/i);
      if (!magnetMatch) continue;
      const tds = row.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
      if (tds.length < 7) continue;
      const titleMatch =
        tds[1].match(/title="([^"]+)"[^>]*>[^<]*<\/a>\s*$/i) ||
        tds[1].match(/<a[^>]+href="\/view\/\d+"[^>]*>([^<]+)<\/a>/i);
      const rawTitle = stripTags(titleMatch?.[1] || "");
      if (!rawTitle) continue;
      const size = stripTags(tds[3]) || "0 B";
      const tsMatch = tds[4].match(/data-timestamp="(\d+)"/i);
      items.push({
        site: "nyaa",
        rawTitle,
        category,
        magnet: magnetMatch[1].replace(/&amp;/g, "&"),
        size,
        sizeBytes: parseSizeToBytes(size),
        seeders: parseInt(stripTags(tds[5]), 10) || 0,
        leechers: parseInt(stripTags(tds[6]), 10) || 0,
        publishedAt: tsMatch ? new Date(Number(tsMatch[1]) * 1000).toISOString() : new Date().toISOString(),
      });
    }
    if (items.length > 0) return items;
  }

  // RSS XML fallback
  const xml = await safeFetchText(`https://nyaa.si/?page=rss&c=${catCode}&q=${encodeURIComponent(q)}`, 7000);
  if (!xml) return [];
  const rssItems: RawScrapedItem[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let im: RegExpExecArray | null;
  while ((im = itemRegex.exec(xml)) !== null && rssItems.length < limit) {
    const el = im[1];
    const rawTitle = extractXmlTag(el, "title");
    if (!rawTitle) continue;
    const infoHash = extractXmlTag(el, "nyaa:infoHash") || extractXmlTag(el, "infoHash");
    const link = extractXmlTag(el, "link");
    const size = extractXmlTag(el, "nyaa:size") || extractXmlTag(el, "size") || "0 B";
    const pubDate = extractXmlTag(el, "pubDate");
    rssItems.push({
      site: "nyaa",
      rawTitle,
      category,
      magnet: infoHash ? `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(rawTitle)}` : undefined,
      torrentUrl: link.endsWith(".torrent") ? link : undefined,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders: parseInt(extractXmlTag(el, "nyaa:seeders") || extractXmlTag(el, "seeders"), 10) || 0,
      leechers: parseInt(extractXmlTag(el, "nyaa:leechers") || extractXmlTag(el, "leechers"), 10) || 0,
      publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
    });
  }
  return rssItems;
}

/**
 * Scrapes PirateBay (apibay.org) JSON API for Movies and TV Series.
 */
export async function scrapeApibayEdge(options: {
  query?: string;
  category: MediaCategory;
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const limit = options.limit ?? 30;
  const catCode = options.category === "movie" ? "201" : options.category === "tv" ? "205" : "200";
  const url = options.query?.trim()
    ? `https://apibay.org/q.php?q=${encodeURIComponent(options.query.trim())}&cat=${catCode}`
    : `https://apibay.org/precompiled/data_top100_${catCode}.json`;

  const text = await safeFetchText(url, 6000);
  if (!text) return [];
  try {
    const data = JSON.parse(text) as Array<{
      name: string;
      info_hash: string;
      seeders: string;
      leechers: string;
      size: string;
      added: string;
    }>;
    if (!Array.isArray(data)) return [];
    const tr = TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join("");
    return data
      .filter((i) => i.info_hash && i.info_hash !== "0000000000000000000000000000000000000000")
      .slice(0, limit)
      .map((i) => {
        const bytes = parseInt(i.size, 10) || 0;
        const added = parseInt(i.added, 10);
        return {
          site: "piratebay",
          rawTitle: i.name,
          category: options.category,
          magnet: `magnet:?xt=urn:btih:${i.info_hash}&dn=${encodeURIComponent(i.name)}${tr}`,
          size: bytes > 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`,
          sizeBytes: bytes,
          seeders: parseInt(i.seeders, 10) || 0,
          leechers: parseInt(i.leechers, 10) || 0,
          publishedAt: Number.isFinite(added) ? new Date(added * 1000).toISOString() : new Date().toISOString(),
        };
      });
  } catch {
    return [];
  }
}

/**
 * Scrapes 1337x mirrors in parallel and resolves magnets from top detail pages.
 */
export async function scrape1337xEdge(options: {
  query?: string;
  category?: MediaCategory;
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "movie";
  const catPath = category === "movie" ? "Movies" : category === "tv" ? "TV" : "Anime";
  const mirrors = ["https://1337x.to", "https://x1337x.ws"];

  try {
    const rows = await Promise.any(
      mirrors.map(async (base) => {
        const url = options.query?.trim()
          ? `${base}/category-search/${encodeURIComponent(options.query.trim())}/${catPath}/1/`
          : `${base}/popular-${category === "movie" ? "movies" : category === "tv" ? "tv" : "anime"}/`;
        const html = await safeFetchText(url, 4500);
        if (!html) throw new Error("Empty");
        const list: RawScrapedItem[] = [];
        const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        let m: RegExpExecArray | null;
        while ((m = trRegex.exec(html)) !== null) {
          const row = m[1];
          const aMatch = row.match(/href="(\/torrent\/[^"]+)"[^>]*>([^<]+)<\/a>/i);
          if (!aMatch) continue;
          const sizeMatch = row.match(/class="[^"]*size[^"]*"[^>]*>([^<]+)/i);
          const seedMatch = row.match(/class="[^"]*seeds[^"]*"[^>]*>(\d+)/i);
          const leechMatch = row.match(/class="[^"]*leeches[^"]*"[^>]*>(\d+)/i);
          const size = stripTags(sizeMatch?.[1] || "0 B");
          list.push({
            site: "1337x",
            rawTitle: stripTags(aMatch[2]),
            category,
            pageUrl: `${base}${aMatch[1]}`,
            size,
            sizeBytes: parseSizeToBytes(size),
            seeders: parseInt(seedMatch?.[1] || "0", 10) || 0,
            leechers: parseInt(leechMatch?.[1] || "0", 10) || 0,
            publishedAt: new Date().toISOString(),
          });
        }
        if (list.length === 0) throw new Error("No rows");
        return list.slice(0, options.limit ?? 8);
      })
    );

    const top = rows.slice(0, 6);
    await Promise.all(
      top.map(async (item) => {
        if (!item.pageUrl) return;
        const detail = await safeFetchText(item.pageUrl, 4500);
        if (!detail) return;
        const mag = detail.match(/href="(magnet:\?xt=urn:btih:[^"]+)"/i);
        if (mag) item.magnet = mag[1].replace(/&amp;/g, "&");
      })
    );
    return top.filter((i) => Boolean(i.magnet));
  } catch {
    return [];
  }
}

/**
 * Scrapes ext.to (supporting direct rows and nested /torrents/ trees) via edge fetch.
 */
export async function scrapeExtEdge(options: {
  query?: string;
  category?: MediaCategory;
  mode?: "trending" | "latest" | "search";
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "movie";
  const catCode = category === "movie" ? "1" : category === "tv" ? "2" : "7";
  const url = options.query?.trim()
    ? `https://ext.to/search/?q=${encodeURIComponent(options.query.trim())}`
    : options.mode === "latest"
    ? `https://ext.to/browse/?cat=${catCode}`
    : `https://ext.to/browse/?cat=${catCode}&sort=seeds`;

  const html = await safeFetchText(url, 5000);
  if (!html) return [];
  const items: RawScrapedItem[] = [];
  const pendingDetail: Array<{ item: RawScrapedItem; detailUrl: string }> = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = trRegex.exec(html)) !== null && items.length < (options.limit ?? 25)) {
    const row = m[1];
    const mag = row.match(/href="(magnet:\?xt=urn:btih:[^"]+)"/i);
    const titleMatch =
      row.match(/title="([^"]{4,})"/i) ||
      row.match(/<a[^>]+href="(\/[^"]+)"[^>]*>([^<]{4,})<\/a>/i);
    const hrefMatch = row.match(/<a[^>]+href="(\/[^"]+)"/i);
    const rawTitle = stripTags(titleMatch?.[2] || titleMatch?.[1] || "");
    if (!rawTitle) continue;
    const seedMatch = row.match(/class="[^"]*seed[^"]*"[^>]*>(\d+)/i);
    const item: RawScrapedItem = {
      site: "ext",
      rawTitle,
      category,
      magnet: mag ? mag[1].replace(/&amp;/g, "&") : undefined,
      pageUrl: hrefMatch ? `https://ext.to${hrefMatch[1]}` : undefined,
      size: "Unknown",
      sizeBytes: 0,
      seeders: parseInt(seedMatch?.[1] || "0", 10) || 0,
      leechers: 0,
      publishedAt: new Date().toISOString(),
    };
    items.push(item);
    if (!item.magnet && item.pageUrl && pendingDetail.length < 6) {
      pendingDetail.push({ item, detailUrl: item.pageUrl });
    }
  }

  if (pendingDetail.length > 0) {
    await Promise.all(
      pendingDetail.map(async ({ item, detailUrl }) => {
        const detail = await safeFetchText(detailUrl, 4000);
        if (!detail) return;
        const mag = detail.match(/href="(magnet:\?xt=urn:btih:[^"]+)"/i);
        if (mag) item.magnet = mag[1].replace(/&amp;/g, "&");
      })
    );
  }
  return items.filter((i) => Boolean(i.magnet || i.pageUrl));
}
