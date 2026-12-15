import {
  CategorizedFeedsResponse,
  MediaCategory,
  OrganizedMediaItem,
  RawScrapedItem,
  TorrentSource,
} from "./types";
import { extractInfoHash, parseReleaseTitle } from "./releaseParser";

const RESOLUTION_WEIGHT: Record<string, number> = {
  "2160p": 40,
  "1080p": 30,
  "720p": 20,
  "480p": 10,
  Unknown: 5,
};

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
      existing.seeders = Math.max(existing.seeders, raw.seeders);
      existing.leechers = Math.max(existing.leechers, raw.leechers);
      existing.magnet = existing.magnet || raw.magnet;
      existing.downloadUrl = existing.downloadUrl || raw.downloadUrl;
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
      downloadUrl: raw.downloadUrl,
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
      if (!existingGroup.sites.includes(source.site)) existingGroup.sites.push(source.site);
      if (!existingGroup.year && source.parsed.year) existingGroup.year = source.parsed.year;
      if (
        (RESOLUTION_WEIGHT[source.parsed.resolution] ?? 0) >
        (RESOLUTION_WEIGHT[existingGroup.bestQuality] ?? 0)
      ) {
        existingGroup.bestQuality = source.parsed.resolution;
      }
      if (source.publishedAt > existingGroup.latestAt) existingGroup.latestAt = source.publishedAt;
    }
  }

  return Array.from(grouped.values())
    .map((group) => {
      group.sources.sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders);
      return group;
    })
    .sort((a, b) => b.totalSeeders - a.totalSeeders);
}

/**
 * Merges items that resolved to the same external provider ID (tmdbId, malId, or imdbId).
 */
export function mergeSimilarByMetadata(items: OrganizedMediaItem[]): OrganizedMediaItem[] {
  const byProvider = new Map<string, OrganizedMediaItem>();
  const result: OrganizedMediaItem[] = [];

  for (const item of items) {
    const providerKey = item.tmdbId
      ? `${item.category}:tmdb:${item.tmdbId}`
      : item.malId
      ? `${item.category}:mal:${item.malId}`
      : item.imdbId
      ? `${item.category}:imdb:${item.imdbId}`
      : null;

    if (!providerKey) {
      result.push(item);
      continue;
    }

    const existing = byProvider.get(providerKey);
    if (!existing) {
      byProvider.set(providerKey, item);
      result.push(item);
    } else {
      const seenIds = new Set(existing.sources.map((s) => s.id));
      for (const s of item.sources) {
        if (!seenIds.has(s.id)) existing.sources.push(s);
      }
      existing.sourceCount = existing.sources.length;
      existing.totalSeeders += item.totalSeeders;
      for (const site of item.sites) {
        if (!existing.sites.includes(site)) existing.sites.push(site);
      }
      existing.sources.sort((a, b) => b.qualityScore - a.qualityScore || b.seeders - a.seeders);
    }
  }

  return result;
}

export function buildCategorizedBuckets(
  items: OrganizedMediaItem[],
  category: MediaCategory
): CategorizedFeedsResponse {
  return {
    category,
    updatedAt: new Date().toISOString(),
    items,
    buckets: {
      trending: [...items].sort((a, b) => b.totalSeeders - a.totalSeeders).slice(0, 24),
      latest: [...items]
        .sort((a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime())
        .slice(0, 24),
      uhd4k: items.filter((i) => i.bestQuality === "2160p").slice(0, 20),
      hd1080p: items.filter((i) => i.bestQuality === "1080p").slice(0, 20),
      batches: items.filter((i) => i.sources.some((s) => s.parsed.isBatch)).slice(0, 20),
    },
  };
}
