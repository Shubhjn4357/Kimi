import { RawScrapedItem } from "./types";

const KAYOANIME_API = "https://kayoanime.com/wp-json/wp/v2/posts";

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#8211;/g, "-").trim();
}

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
      const postTitle = stripHtml(post.title?.rendered || "");
      if (!postTitle) continue;

      const bodyHtml = post.content?.rendered || "";
      const links: Array<{ label: string; href: string }> = [];
      const aRegex = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = aRegex.exec(bodyHtml)) !== null) {
        const href = m[1] || "";
        const text = stripHtml(m[2] || "");
        if (HOST_PATTERN.test(href)) {
          links.push({ label: text || "Download", href });
        }
      }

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
