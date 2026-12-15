import * as cheerio from "cheerio";
import { RawScrapedItem } from "./types";

const KAYOANIME_API = "https://kayoanime.com/wp-json/wp/v2/posts";

interface WpPost {
  id: number;
  link: string;
  modified: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
}

const HOST_PATTERN = /(drive\.google\.com|mega\.nz|terabox|mediafire\.com|gofile\.io|pixeldrain\.com|1fichier\.com|kayoanime\.com\/)/i;

/**
 * Queries Kayoanime's public WordPress REST JSON API for anime download posts (Sub & Dual Audio/Dub).
 */
export async function searchKayoanime(query: string, limit = 6): Promise<RawScrapedItem[]> {
  if (!query.trim()) return [];
  const url = `${KAYOANIME_API}?search=${encodeURIComponent(query.trim())}&per_page=${limit}`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5500),
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return [];
    const posts = (await res.json()) as WpPost[];
    if (!Array.isArray(posts)) return [];

    const items: RawScrapedItem[] = [];
    for (const post of posts) {
      const titleHtml = post.title?.rendered || "";
      const postTitle = cheerio.load(titleHtml).text().trim();
      if (!postTitle) continue;

      const $ = cheerio.load(post.content?.rendered || "");
      const links: Array<{ label: string; href: string }> = [];

      $("a[href]").each((_, el) => {
        const href = $(el).attr("href") || "";
        const text = $(el).text().trim();
        if (href.startsWith("http") && HOST_PATTERN.test(href)) {
          links.push({ label: text || "Download", href });
        }
      });

      if (links.length === 0) {
        items.push({
          site: "kayoanime",
          rawTitle: postTitle,
          category: "anime",
          downloadUrl: post.link,
          pageUrl: post.link,
          size: "Batch/DDL",
          sizeBytes: 0,
          seeders: 50,
          leechers: 0,
          publishedAt: post.modified || new Date().toISOString(),
        });
      } else {
        for (const l of links.slice(0, 4)) {
          const isDualOrDub = /dual|dub|eng/i.test(`${postTitle} ${l.label}`);
          items.push({
            site: "kayoanime",
            rawTitle: `${postTitle} [${l.label}]${isDualOrDub ? " Dual Audio" : " Eng Sub"}`,
            category: "anime",
            downloadUrl: l.href,
            pageUrl: post.link,
            size: "DDL",
            sizeBytes: 0,
            seeders: 60,
            leechers: 0,
            publishedAt: post.modified || new Date().toISOString(),
          });
        }
      }
    }
    return items;
  } catch {
    return [];
  }
}
