import {
  CategorizedFeedsResponse,
  MediaCategory,
  OrganizedMediaItem,
  RawScrapedItem,
  SourceSite,
  TorrentSource,
} from "../types.js";
import { extractInfoHash, parseReleaseTitle } from "../scraper/releaseParser.js";

const RESOLUTION_WEIGHT: Record<string, number> = {
  "2160p": 40,
  "1080p": 30,
  "720p": 20,
  "480p": 10,
  Unknown: 5,
};

/**
 * Computes a ranking score for a torrent source based on resolution, audio, and seeder health.
 */
export function scoreSource(
  resolution: string,
  audioType: string,
  seeders: number,
  isBatch: boolean
): number {
  const resScore = RESOLUTION_WEIGHT[resolution] ?? 5;
  const audioBonus = audioType === "dual" ? 8 : audioType === "sub" ? 4 : 2;
  const seederScore = Math.min(40, Math.log10(Math.max(1, seeders)) * 15);
  const batchPenalty = isBatch ? -2 : 0;
  return Math.round((resScore + audioBonus + seederScore + batchPenalty) * 10) / 10;
}

/**
 * Deduplicates raw scraped items by infoHash (or normalized title+size), parses release
 * metadata, and combines sources into categorized OrganizedMediaItem groups.
 */
export function deduplicateAndOrganize(
  rawItems: RawScrapedItem[],
  filterCategory?: MediaCategory
): OrganizedMediaItem[] {
  const dedupedSources = new Map<string, TorrentSource>();

  for (const raw of rawItems) {
    if (filterCategory && raw.category !== filterCategory) continue;

    const infoHash = extractInfoHash(raw.magnet);
    const parsed = parseReleaseTitle(raw.rawTitle, raw.category);
    const dedupeKey =
      infoHash || `${raw.category}:${raw.rawTitle.toLowerCase().replace(/\s+/g, "")}:${raw.sizeBytes}`;

    const qualityScore = scoreSource(parsed.resolution, parsed.audioType, raw.seeders, parsed.isBatch);

    const existing = dedupedSources.get(dedupeKey);
    if (existing) {
      // Merge duplicate torrent from multiple sites keeping the best seeder count and magnet
      existing.seeders = Math.max(existing.seeders, raw.seeders);
      existing.leechers = Math.max(existing.leechers, raw.leechers);
      existing.magnet = existing.magnet || raw.magnet;
      existing.torrentUrl = existing.torrentUrl || raw.torrentUrl;
      existing.qualityScore = Math.max(existing.qualityScore, qualityScore);
      continue;
    }

    dedupedSources.set(dedupeKey, {
      id: `${raw.site}-${dedupeKey.slice(0, 16)}`,
      site: raw.site,
      rawTitle: raw.rawTitle,
      parsed,
      magnet: raw.magnet,
      torrentUrl: raw.torrentUrl,
      pageUrl: raw.pageUrl,
      infoHash,
      size: raw.size,
      sizeBytes: raw.sizeBytes,
      seeders: raw.seeders,
      leechers: raw.leechers,
      publishedAt: raw.publishedAt,
      qualityScore,
    });
  }

  // Group deduplicated sources by canonical title key
  const grouped = new Map<string, OrganizedMediaItem>();

  for (const source of dedupedSources.values()) {
    const key = source.parsed.canonicalKey;
    const existingGroup = grouped.get(key);

    if (!existingGroup) {
      grouped.set(key, {
        id: key,
        canonicalKey: key,
        title: source.parsed.cleanTitle,
        category: filterCategory || (key.split(":")[0] as MediaCategory),
        year: source.parsed.year,
        bestQuality: source.parsed.resolution,
        totalSeeders: source.seeders,
        sourceCount: 1,
        sites: [source.site],
        sources: [source],
        latestAt: source.publishedAt,
      });
    } else {
      existingGroup.sources.push(source);
      existingGroup.sourceCount = existingGroup.sources.length;
      existingGroup.totalSeeders += source.seeders;
      if (!existingGroup.sites.includes(source.site)) {
        existingGroup.sites.push(source.site);
      }
      if (!existingGroup.year && source.parsed.year) {
        existingGroup.year = source.parsed.year;
      }
      if (
        (RESOLUTION_WEIGHT[source.parsed.resolution] ?? 0) >
        (RESOLUTION_WEIGHT[existingGroup.bestQuality] ?? 0)
      ) {
        existingGroup.bestQuality = source.parsed.resolution;
      }
      if (source.publishedAt > existingGroup.latestAt) {
        existingGroup.latestAt = source.publishedAt;
      }
    }
  }

  const organized = Array.from(grouped.values()).map((group) => {
    group.sources.sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders);
    return group;
  });

  return organized.sort((a, b) => b.totalSeeders - a.totalSeeders);
}

/**
 * Arranges organized media items into categorized workflow buckets (trending, latest, 4K, 1080p, batches).
 */
export function buildCategorizedBuckets(
  items: OrganizedMediaItem[],
  category: MediaCategory
): CategorizedFeedsResponse {
  const trending = [...items].sort((a, b) => b.totalSeeders - a.totalSeeders).slice(0, 24);
  const latest = [...items]
    .sort((a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime())
    .slice(0, 24);
  const uhd4k = items.filter((i) => i.bestQuality === "2160p").slice(0, 20);
  const hd1080p = items.filter((i) => i.bestQuality === "1080p").slice(0, 20);
  const batches = items.filter((i) => i.sources.some((s) => s.parsed.isBatch)).slice(0, 20);

  return {
    category,
    updatedAt: new Date().toISOString(),
    items,
    buckets: {
      trending,
      latest,
      uhd4k,
      hd1080p,
      batches,
    },
  };
}
