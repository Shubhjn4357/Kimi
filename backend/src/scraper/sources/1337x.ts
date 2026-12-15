import * as cheerio from "cheerio";
import { MediaCategory, RawScrapedItem } from "../../types.js";
import { fetchHtmlWithObscura, scrapeBatchWithObscura } from "../obscura.js";
import { parseSizeToBytes } from "../releaseParser.js";

const MIRRORS = ["https://1337x.to", "https://x1337x.ws", "https://1337x.st"];

const CAT_PATH: Record<MediaCategory, string> = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
};

/**
 * Scrapes 1337x search/trending pages and resolves magnet links from top detail pages.
 */
export async function scrape1337x(options: {
  query?: string;
  category?: MediaCategory;
  limit?: number;
}): Promise<RawScrapedItem[]> {
  const category = options.category ?? "movie";
  const limit = options.limit ?? 15;
  const catName = CAT_PATH[category];

  const tasks = MIRRORS.map(async (base) => {
    const url = options.query?.trim()
      ? `${base}/category-search/${encodeURIComponent(options.query.trim())}/${catName}/1/`
      : `${base}/popular-${category === "movie" ? "movies" : category === "tv" ? "tv" : "anime"}/`;

    const { html } = await fetchHtmlWithObscura(url, { preferDirect: true, timeoutMs: 5000 });
    const rows = parse1337xListHtml(html, base, category).slice(0, limit);
    if (rows.length === 0) throw new Error("Empty 1337x result");
    return rows;
  });

  try {
    const rows = await Promise.any(tasks);
    const topRows = rows.slice(0, 8);
    const detailHtmls = await scrapeBatchWithObscura(
      topRows.map((r) => r.pageUrl!).filter(Boolean),
      4
    );
    topRows.forEach((row, idx) => {
      const detail = detailHtmls[idx];
      if (!detail) return;
      const $ = cheerio.load(detail);
      const magnet = $('a[href^="magnet:"]').first().attr("href");
      if (magnet) row.magnet = magnet;
    });
    return topRows.filter((r) => Boolean(r.magnet));
  } catch {
    return [];
  }
}

/**
 * Parses 1337x listing table rows into RawScrapedItem entries (without magnets yet).
 */
export function parse1337xListHtml(
  html: string,
  baseUrl = "https://1337x.to",
  category: MediaCategory = "movie"
): RawScrapedItem[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $("table.table-list tbody tr").each((_, row) => {
    const nameAnchor = $(row).find("td.name a[href^='/torrent/']").first();
    const rawTitle = nameAnchor.text().trim();
    const href = nameAnchor.attr("href");
    if (!rawTitle || !href) return;

    const seeders = parseInt($(row).find("td.seeds").text().trim(), 10) || 0;
    const leechers = parseInt($(row).find("td.leeches").text().trim(), 10) || 0;
    const size = $(row).find("td.size").clone().children().remove().end().text().trim() || "0 B";
    const dateText = $(row).find("td.coll-date").text().trim();

    items.push({
      site: "1337x",
      rawTitle,
      category,
      pageUrl: `${baseUrl}${href}`,
      size,
      sizeBytes: parseSizeToBytes(size),
      seeders,
      leechers,
      publishedAt: dateText || new Date().toISOString(),
    });
  });

  return items;
}
