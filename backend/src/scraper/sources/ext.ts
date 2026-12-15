import * as cheerio from "cheerio";
import { MediaCategory, RawScrapedItem } from "../../types.js";
import { fetchHtmlWithObscura } from "../obscura.js";
import { parseSizeToBytes } from "../releaseParser.js";

const EXT_BASE = "https://ext.to";

const EXT_CATEGORY_PATHS: Record<MediaCategory, { trending: string; latest: string; searchCat: string }> = {
  movie: { trending: "/browse/?cat=1&sort=seeds", latest: "/browse/?cat=1", searchCat: "1" },
  tv: { trending: "/browse/?cat=2&sort=seeds", latest: "/browse/?cat=2", searchCat: "2" },
  anime: { trending: "/browse/?cat=7&sort=seeds", latest: "/browse/?cat=7", searchCat: "7" },
};

export interface ExtQueryOptions {
  query?: string;
  category?: MediaCategory;
  mode?: "trending" | "latest" | "search";
  limit?: number;
}

/**
 * Scrapes ext.to using Obscura for movies, TV series, and anime torrents.
 */
export async function scrapeExt(options: ExtQueryOptions = {}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "movie";
  const mode = options.mode ?? (options.query ? "search" : "trending");
  const limit = options.limit ?? 35;
  const cfg = EXT_CATEGORY_PATHS[category];

  let url = `${EXT_BASE}${cfg.trending}`;
  if (mode === "latest") {
    url = `${EXT_BASE}${cfg.latest}`;
  } else if (mode === "search" && options.query?.trim()) {
    const params = new URLSearchParams({
      q: options.query.trim(),
      cat: cfg.searchCat,
    });
    url = `${EXT_BASE}/browse/?${params.toString()}`;
  }

  const { html } = await fetchHtmlWithObscura(url, { stealth: true, timeoutMs: 8000 });
  return parseExtHtml(html, category).slice(0, limit);
}

/**
 * Parses ext.to browse/search HTML tables and cards into RawScrapedItem entries.
 */
export function parseExtHtml(html: string, defaultCategory: MediaCategory = "movie"): RawScrapedItem[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $("table.table-striped tbody tr, table.search-table tbody tr, table tbody tr").each((_, row) => {
    const rowEl = $(row);
    const titleAnchor = rowEl
      .find('a.torrent-title-link, td:first-child a[href*="/"], a[href*="-t"]')
      .filter((__, el) => $(el).text().trim().length > 2)
      .first();

    const rawTitle = titleAnchor.attr("title")?.trim() || titleAnchor.text().trim();
    if (!rawTitle || rawTitle.length < 3) return;

    const href = titleAnchor.attr("href");
    const magnet = rowEl.find('a[href^="magnet:"]').attr("href");
    const torrentHref = rowEl.find('a[href$=".torrent"]').attr("href");

    const cells = rowEl.find("td");
    let size = "Unknown";
    let seeders = 0;
    let leechers = 0;
    let publishedAt = new Date().toISOString();

    cells.each((__, cell) => {
      const text = $(cell).text().trim();
      if (/\d+(?:\.\d+)?\s*(?:GiB|GB|MiB|MB|TiB|TB|KiB|KB)/i.test(text)) {
        size = text.match(/[\d.]+\s*(?:GiB|GB|MiB|MB|TiB|TB|KiB|KB)/i)?.[0] || size;
      } else if ($(cell).hasClass("text-success") || $(cell).find(".text-success").length > 0) {
        const s = parseInt(text.replace(/,/g, ""), 10);
        if (!Number.isNaN(s)) seeders = s;
      } else if ($(cell).hasClass("text-danger") || $(cell).find(".text-danger").length > 0) {
        const l = parseInt(text.replace(/,/g, ""), 10);
        if (!Number.isNaN(l)) leechers = l;
      } else if (/\b(?:ago|min|hour|day|week|month|year|\d{4}-\d{2}-\d{2})\b/i.test(text) && text.length < 32) {
        publishedAt = text;
      }
    });

    // Fallback numeric columns for seeders/leechers if classes are absent
    if (seeders === 0 && cells.length >= 5) {
      const numericCells = cells
        .toArray()
        .map((c) => $(c).text().trim().replace(/,/g, ""))
        .filter((t) => /^\d+$/.test(t))
        .map((t) => parseInt(t, 10));
      if (numericCells.length >= 2) {
        seeders = numericCells[numericCells.length - 2];
        leechers = numericCells[numericCells.length - 1];
      }
    }

    const rowText = rowEl.text().toLowerCase();
    let category: MediaCategory = defaultCategory;
    if (rowText.includes("anime")) category = "anime";
    else if (rowText.includes("tv") || /\bS\d{1,2}E\d{1,2}\b/i.test(rawTitle)) category = "tv";
    else if (rowText.includes("movie")) category = "movie";

    items.push({
      site: "ext",
      rawTitle,
      category,
      magnet,
      torrentUrl: torrentHref ? (torrentHref.startsWith("http") ? torrentHref : `${EXT_BASE}${torrentHref}`) : undefined,
      pageUrl: href ? (href.startsWith("http") ? href : `${EXT_BASE}${href}`) : undefined,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders,
      leechers,
      publishedAt,
    });
  });

  return items;
}
