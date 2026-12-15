import * as cheerio from "cheerio";
import { MediaCategory, RawScrapedItem } from "../../types.js";
import { fetchHtmlWithObscura } from "../obscura.js";
import { parseSizeToBytes } from "../releaseParser.js";

const NYAA_BASE = "https://nyaa.si";

const NYAA_CATEGORY_MAP: Record<MediaCategory, string> = {
  anime: "1_2", // Anime - English-translated
  movie: "4_1", // Live Action - English-translated
  tv: "4_1",
};

export interface NyaaQueryOptions {
  query?: string;
  category?: MediaCategory;
  sort?: "seeders" | "id";
  order?: "desc" | "asc";
  limit?: number;
}

/**
 * Scrapes nyaa.si HTML table for torrents matching a query or trending/latest feed.
 */
export async function scrapeNyaa(options: NyaaQueryOptions = {}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "anime";
  const catCode = NYAA_CATEGORY_MAP[category] || "1_2";
  const sort = options.sort ?? "seeders";
  const order = options.order ?? "desc";
  const limit = options.limit ?? 35;

  const params = new URLSearchParams({
    f: "0",
    c: catCode,
    q: options.query?.trim() || "",
    s: sort,
    o: order,
  });

  const url = `${NYAA_BASE}/?${params.toString()}`;
  const { html } = await fetchHtmlWithObscura(url, { preferDirect: true, timeoutMs: 15000 });
  const parsed = parseNyaaHtml(html, category);
  if (parsed.length > 0) {
    return parsed.slice(0, limit);
  }

  // Fallback to nyaa.si RSS XML feed if HTML returned empty
  const rssParams = new URLSearchParams({
    page: "rss",
    c: catCode,
    q: options.query?.trim() || "",
  });
  const rssUrl = `${NYAA_BASE}/?${rssParams.toString()}`;
  const rssRes = await fetch(rssUrl, {
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "Mozilla/5.0" },
  }).catch(() => null);
  if (!rssRes || !rssRes.ok) return [];
  const xml = await rssRes.text();
  return parseNyaaRss(xml, category).slice(0, limit);
}

/**
 * Parses nyaa.si RSS XML into RawScrapedItem entries.
 */
export function parseNyaaRss(xml: string, defaultCategory: MediaCategory = "anime"): RawScrapedItem[] {
  if (!xml) return [];
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: RawScrapedItem[] = [];

  $("item").each((_, el) => {
    const rawTitle = $(el).find("title").text().trim();
    if (!rawTitle) return;
    const infoHash = $(el).find("nyaa\\:infoHash, infoHash").text().trim();
    const link = $(el).find("link").text().trim();
    const guid = $(el).find("guid").text().trim();
    const size = $(el).find("nyaa\\:size, size").text().trim() || "0 B";
    const seeders = parseInt($(el).find("nyaa\\:seeders, seeders").text().trim(), 10) || 0;
    const leechers = parseInt($(el).find("nyaa\\:leechers, leechers").text().trim(), 10) || 0;
    const pubDate = $(el).find("pubDate").text().trim();

    const magnet = infoHash
      ? `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(rawTitle)}`
      : undefined;

    items.push({
      site: "nyaa",
      rawTitle,
      category: defaultCategory,
      magnet,
      torrentUrl: link.endsWith(".torrent") ? link : undefined,
      pageUrl: guid || undefined,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders,
      leechers,
      publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
    });
  });

  return items;
}

/**
 * Parses nyaa.si torrent listing HTML into normalized RawScrapedItem entries.
 */
export function parseNyaaHtml(html: string, defaultCategory: MediaCategory = "anime"): RawScrapedItem[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $("table.torrent-list tbody tr").each((_, row) => {
    const tds = $(row).find("td");
    if (tds.length < 7) return;

    const catLink = $(tds[0]).find("a").attr("href") || "";
    const titleLinks = $(tds[1]).find("a");
    // Last non-comment link is the torrent title
    const titleEl = titleLinks.filter((_, el) => !$(el).hasClass("comments")).last();
    const rawTitle = titleEl.attr("title") || titleEl.text().trim();
    const pageHref = titleEl.attr("href");
    if (!rawTitle) return;

    const magnet = $(tds[2]).find('a[href^="magnet:"]').attr("href");
    const torrentHref = $(tds[2]).find('a[href$=".torrent"]').attr("href");

    const size = $(tds[3]).text().trim() || "0 B";
    const dateStr = $(tds[4]).attr("data-timestamp")
      ? new Date(Number($(tds[4]).attr("data-timestamp")) * 1000).toISOString()
      : $(tds[4]).text().trim() || new Date().toISOString();
    const seeders = parseInt($(tds[5]).text().trim(), 10) || 0;
    const leechers = parseInt($(tds[6]).text().trim(), 10) || 0;

    let category: MediaCategory = defaultCategory;
    if (catLink.includes("c=1_")) category = "anime";

    items.push({
      site: "nyaa",
      rawTitle,
      category,
      subCategory: catLink.split("c=")[1] || undefined,
      magnet,
      torrentUrl: torrentHref ? `${NYAA_BASE}${torrentHref}` : undefined,
      pageUrl: pageHref ? `${NYAA_BASE}${pageHref}` : undefined,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders,
      leechers,
      publishedAt: dateStr,
    });
  });

  return items;
}
