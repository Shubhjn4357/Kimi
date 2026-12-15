const ANIKOTO_BASE = "https://anikoto.cz";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface AnikotoCard {
  slug: string;
  title: string;
  poster: string;
  type: string;
  subCount: number;
  dubCount: number;
  totalEpisodes?: number;
  malId?: number;
  score?: string;
  watchPath: string;
}

export interface AnikotoEpisode {
  num: number;
  title: string;
  dataId: string;
  dataIds: string;
  sub: boolean;
  dub: boolean;
  malId?: number;
}

export interface AnikotoServer {
  name: string;
  audio: "sub" | "dub";
  linkId: string;
  embedUrl?: string;
}

export interface AnikotoWatchData {
  slug: string;
  animeId: string;
  malId?: number;
  title: string;
  poster?: string;
  synopsis?: string;
  type?: string;
  status?: string;
  score?: string;
  genres: string[];
  episodes: AnikotoEpisode[];
  activeEpisode: number;
  servers: AnikotoServer[];
}

const SECTION_PATH_MAP: Record<string, string> = {
  home: "/home",
  updated: "/latest-updated",
  "latest-updated": "/latest-updated",
  added: "/new-release",
  "new-release": "/new-release",
  popular: "/most-viewed",
  "most-viewed": "/most-viewed",
  upcoming: "/status/not-yet-aired",
  ongoing: "/status/currently-airing",
  completed: "/status/finished-airing",
  "az-list/all": "/az-list",
};

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .trim();
}

function buildSectionUrl(section: string, page: number): string {
  const clean = section.trim().toLowerCase();
  let path = SECTION_PATH_MAP[clean];
  if (!path) {
    if (clean.startsWith("genre/") || clean.startsWith("type/") || clean.startsWith("status/") || clean.startsWith("az-list/")) {
      path = `/${clean}`;
    } else {
      path = `/latest-updated`;
    }
  }
  return page > 1 ? `${ANIKOTO_BASE}${path}?page=${page}` : `${ANIKOTO_BASE}${path}`;
}

function parseCatalogCards(html: string): AnikotoCard[] {
  const cards: AnikotoCard[] = [];
  const seen = new Set<string>();
  const linkRegex = /href="(?:https?:\/\/anikoto\.cz)?\/watch\/([^/"?#]+)(?:\/ep-\d+)?"/gi;
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(html)) !== null && cards.length < 36) {
    const slug = match[1];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const start = Math.max(0, match.index - 400);
    const end = Math.min(html.length, match.index + 1600);
    const chunk = html.slice(start, end);

    const posterMatch = chunk.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i);
    const titleMatch =
      chunk.match(/class="d-title[^"]*"[^>]*>([^<]+)</i) ||
      chunk.match(/title="([^"]+)"/i) ||
      chunk.match(/alt="([^"]+)"/i);
    const subMatch = chunk.match(/class="[^"]*sub[^"]*"[^>]*>(?:<[^>]+>)*\s*(\d+)/i);
    const dubMatch = chunk.match(/class="[^"]*dub[^"]*"[^>]*>(?:<[^>]+>)*\s*(\d+)/i);
    const typeMatch = chunk.match(/class="[^"]*type[^"]*"[^>]*>([^<]+)</i);

    const title = decodeHtml(titleMatch?.[1] || slug.replace(/-[a-z0-9]{4,}$/i, "").replace(/-/g, " "));
    const poster = posterMatch?.[1] || "";
    if (!title || title.length < 2) continue;

    cards.push({
      slug,
      title,
      poster: poster.startsWith("//") ? `https:${poster}` : poster,
      type: decodeHtml(typeMatch?.[1] || "TV").toUpperCase(),
      subCount: subMatch ? Number(subMatch[1]) : 0,
      dubCount: dubMatch ? Number(dubMatch[1]) : 0,
      watchPath: `/watch/${slug}/ep-1`,
    });
  }

  return cards;
}

async function enrichAnikotoMalIds(cards: AnikotoCard[]): Promise<void> {
  await Promise.all(
    cards.slice(0, 24).map(async (card) => {
      try {
        const res = await fetch("https://graphql.anilist.co", {
          method: "POST",
          signal: AbortSignal.timeout(2500),
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            query: `query ($search: String) {
              Media(search: $search, type: ANIME) {
                idMal
                averageScore
                coverImage { large }
              }
            }`,
            variables: { search: card.title },
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: { Media?: { idMal?: number; averageScore?: number; coverImage?: { large?: string } } };
        };
        const m = json.data?.Media;
        if (m?.idMal) card.malId = m.idMal;
        if (m?.averageScore) card.score = (m.averageScore / 10).toFixed(1);
        if (!card.poster && m?.coverImage?.large) card.poster = m.coverImage.large;
      } catch {
        // Ignore enrichment errors
      }
    })
  );
}

/** Fetch and parse an Anikoto.cz catalog section (updated, added, popular, upcoming, ongoing, completed, genre/*, type/*). */
export async function fetchAnikotoCatalog(
  section: string,
  page = 1
): Promise<{ section: string; page: number; count: number; items: AnikotoCard[] }> {
  const url = buildSectionUrl(section, page);
  const res = await fetch(url, {
    signal: AbortSignal.timeout(6000),
    headers: { "User-Agent": UA, Accept: "text/html" },
  });
  if (!res.ok) {
    throw new Error(`Anikoto returned HTTP ${res.status}`);
  }
  const html = await res.text();
  const items = parseCatalogCards(html);
  await enrichAnikotoMalIds(items);
  return { section, page, count: items.length, items };
}

export async function searchAnikotoByTitle(title: string): Promise<AnikotoCard | null> {
  const url = `${ANIKOTO_BASE}/filter?keyword=${encodeURIComponent(title)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    headers: { "User-Agent": UA, Accept: "text/html" },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const cards = parseCatalogCards(html);
  return cards[0] || null;
}

/** Resolve Anikoto episodes, SUB/DUB server list, and megaplay.buzz embed URLs for a watch slug. */
export async function resolveAnikotoWatch(slug: string, epNum = 1): Promise<AnikotoWatchData> {
  const pageUrl = `${ANIKOTO_BASE}/watch/${slug}/ep-${epNum}`;
  const pageRes = await fetch(pageUrl, {
    signal: AbortSignal.timeout(6000),
    headers: { "User-Agent": UA, Accept: "text/html" },
  });
  if (!pageRes.ok) throw new Error(`Anikoto watch page HTTP ${pageRes.status}`);
  const html = await pageRes.text();

  const animeIdMatch =
    html.match(/data-id="(\d+)"/i) ||
    html.match(/anime\/getinfo\/(\d+)/i) ||
    html.match(/ajax\/episode\/list\/(\d+)/i);
  const animeId = animeIdMatch?.[1] || "";

  const malMatch = html.match(/data-mal="(\d+)"/i);
  const titleMatch = html.match(/<h1[^>]*>([^<]+)<\/h1>/i);
  const posterMatch = html.match(/<meta property="og:image" content="([^"]+)"/i);
  const descMatch = html.match(/<meta name="description" content="([^"]+)"/i);

  const episodes: AnikotoEpisode[] = [];
  if (animeId) {
    const epRes = await fetch(`${ANIKOTO_BASE}/ajax/episode/list/${animeId}?vrf=`, {
      signal: AbortSignal.timeout(5000),
      headers: { "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", Referer: pageUrl },
    });
    if (epRes.ok) {
      const epJson = (await epRes.json()) as { result?: string };
      const epHtml = epJson.result || "";
      const epRegex = /<a[^>]+data-id="([^"]+)"[^>]+data-num="(\d+)"[^>]*data-mal="(\d*)"[^>]*data-sub="(\d)"[^>]*data-dub="(\d)"[^>]*data-ids="([^"]+)"[^>]*>[\s\S]*?<span[^>]*>([^<]*)<\/span>/gi;
      let m: RegExpExecArray | null;
      while ((m = epRegex.exec(epHtml)) !== null) {
        episodes.push({
          dataId: m[1],
          num: Number(m[2]),
          malId: m[3] ? Number(m[3]) : undefined,
          sub: m[4] === "1",
          dub: m[5] === "1",
          dataIds: m[6],
          title: decodeHtml(m[7] || `Episode ${m[2]}`),
        });
      }
    }
  }

  const targetEp = episodes.find((e) => e.num === epNum) || episodes[0];
  const servers: AnikotoServer[] = [];

  if (targetEp?.dataIds) {
    const srvRes = await fetch(
      `${ANIKOTO_BASE}/ajax/server/list?servers=${encodeURIComponent(targetEp.dataIds)}`,
      {
        signal: AbortSignal.timeout(5000),
        headers: { "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", Referer: pageUrl },
      }
    );
    if (srvRes.ok) {
      const srvJson = (await srvRes.json()) as { result?: string };
      const srvHtml = srvJson.result || "";
      const subSection = srvHtml.split(/data-type="dub"/i)[0] || srvHtml;
      const dubSection = srvHtml.split(/data-type="dub"/i)[1] || "";

      const extractServers = (block: string, audio: "sub" | "dub") => {
        const re = /data-link-id="([^"]+)"[^>]*>([^<]+)</gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(block)) !== null) {
          servers.push({ linkId: m[1], name: decodeHtml(m[2]), audio });
        }
      };
      extractServers(subSection, "sub");
      extractServers(dubSection, "dub");

      await Promise.all(
        servers.slice(0, 6).map(async (srv) => {
          try {
            const getRes = await fetch(
              `${ANIKOTO_BASE}/ajax/server?get=${encodeURIComponent(srv.linkId)}`,
              {
                signal: AbortSignal.timeout(4000),
                headers: { "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", Referer: pageUrl },
              }
            );
            if (!getRes.ok) return;
            const getJson = (await getRes.json()) as { result?: { url?: string } };
            if (getJson.result?.url) {
              srv.embedUrl = `${getJson.result.url}?autostart=true`;
            }
          } catch {
            // Skip failed server resolution
          }
        })
      );
    }
  }

  return {
    slug,
    animeId,
    malId: malMatch ? Number(malMatch[1]) : episodes[0]?.malId,
    title: decodeHtml(titleMatch?.[1] || slug),
    poster: posterMatch?.[1],
    synopsis: descMatch?.[1] ? decodeHtml(descMatch[1]) : undefined,
    genres: [],
    episodes,
    activeEpisode: targetEp?.num || epNum,
    servers,
  };
}
