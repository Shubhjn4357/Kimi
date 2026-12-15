import * as cheerio from "cheerio";
import { MediaCategory, RawScrapedItem } from "./types";
import { parseSizeToBytes } from "./releaseParser";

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
    const $ = cheerio.load(html);
    const items: RawScrapedItem[] = [];
    $("table.torrent-list tbody tr").each((_, row) => {
      const tds = $(row).find("td");
      if (tds.length < 7) return;
      const titleEl = $(tds[1]).find("a").filter((__, el) => !$(el).hasClass("comments")).last();
      const rawTitle = titleEl.attr("title") || titleEl.text().trim();
      if (!rawTitle) return;
      const magnet = $(tds[2]).find('a[href^="magnet:"]').attr("href");
      const size = $(tds[3]).text().trim() || "0 B";
      const ts = $(tds[4]).attr("data-timestamp");
      items.push({
        site: "nyaa",
        rawTitle,
        category,
        magnet,
        size,
        sizeBytes: parseSizeToBytes(size),
        seeders: parseInt($(tds[5]).text().trim(), 10) || 0,
        leechers: parseInt($(tds[6]).text().trim(), 10) || 0,
        publishedAt: ts ? new Date(Number(ts) * 1000).toISOString() : new Date().toISOString(),
      });
    });
    if (items.length > 0) return items.slice(0, limit);
  }

  // RSS XML fallback
  const xml = await safeFetchText(`https://nyaa.si/?page=rss&c=${catCode}&q=${encodeURIComponent(q)}`, 7000);
  if (!xml) return [];
  const $ = cheerio.load(xml, { xmlMode: true });
  const rssItems: RawScrapedItem[] = [];
  $("item").each((_, el) => {
    const rawTitle = $(el).find("title").text().trim();
    if (!rawTitle) return;
    const infoHash = $(el).find("nyaa\\:infoHash, infoHash").text().trim();
    const link = $(el).find("link").text().trim();
    const size = $(el).find("nyaa\\:size, size").text().trim() || "0 B";
    const pubDate = $(el).find("pubDate").text().trim();
    rssItems.push({
      site: "nyaa",
      rawTitle,
      category,
      magnet: infoHash ? `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(rawTitle)}` : undefined,
      torrentUrl: link.endsWith(".torrent") ? link : undefined,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders: parseInt($(el).find("nyaa\\:seeders, seeders").text().trim(), 10) || 0,
      leechers: parseInt($(el).find("nyaa\\:leechers, leechers").text().trim(), 10) || 0,
      publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
    });
  });
  return rssItems.slice(0, limit);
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
        const $ = cheerio.load(html);
        const list: RawScrapedItem[] = [];
        $("table.table-list tbody tr").each((_, row) => {
          const anchor = $(row).find("td.name a[href^='/torrent/']").first();
          const rawTitle = anchor.text().trim();
          const href = anchor.attr("href");
          if (!rawTitle || !href) return;
          const size = $(row).find("td.size").clone().children().remove().end().text().trim() || "0 B";
          list.push({
            site: "1337x",
            rawTitle,
            category,
            pageUrl: `${base}${href}`,
            size,
            sizeBytes: parseSizeToBytes(size),
            seeders: parseInt($(row).find("td.seeds").text().trim(), 10) || 0,
            leechers: parseInt($(row).find("td.leeches").text().trim(), 10) || 0,
            publishedAt: new Date().toISOString(),
          });
        });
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
        const $ = cheerio.load(detail);
        item.magnet = $('a[href^="magnet:"]').first().attr("href");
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
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];
  $("table tbody tr").each((_, row) => {
    const anchor = $(row).find("a").filter((__, el) => $(el).text().trim().length > 3).first();
    const rawTitle = anchor.attr("title")?.trim() || anchor.text().trim();
    if (!rawTitle) return;
    const magnet = $(row).find('a[href^="magnet:"]').attr("href");
    if (!magnet) return;
    items.push({
      site: "ext",
      rawTitle,
      category,
      magnet,
      size: "Unknown",
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
      publishedAt: new Date().toISOString(),
    });
  });
  return items.slice(0, options.limit ?? 25);
}
