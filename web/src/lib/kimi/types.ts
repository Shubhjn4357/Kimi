export type MediaCategory = "anime" | "movie" | "tv";
export type SourceSite = "nyaa" | "ext" | "1337x" | "piratebay" | "kayoanime" | "moviebox";
export type AudioType = "sub" | "dub" | "dual" | "raw";

export interface RawScrapedItem {
  site: SourceSite;
  rawTitle: string;
  category: MediaCategory;
  subCategory?: string;
  magnet?: string;
  downloadUrl?: string;
  torrentUrl?: string;
  pageUrl?: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  publishedAt: string;
}

export interface ParsedRelease {
  cleanTitle: string;
  canonicalKey: string;
  year?: number;
  season?: number;
  episode?: number;
  episodeRange?: string;
  resolution: string;
  source: string;
  codec: string;
  audioType: AudioType;
  releaseGroup?: string;
  isBatch: boolean;
}

export interface TorrentSource {
  id: string;
  site: SourceSite;
  rawTitle: string;
  parsed: ParsedRelease;
  magnet?: string;
  downloadUrl?: string;
  torrentUrl?: string;
  pageUrl?: string;
  infoHash?: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  publishedAt: string;
  qualityScore: number;
}

export interface OrganizedMediaItem {
  id: string;
  canonicalKey: string;
  title: string;
  category: MediaCategory;
  year?: number;
  tmdbId?: number;
  malId?: number;
  anilistId?: number;
  imdbId?: string;
  poster?: string;
  backdrop?: string;
  score?: number | string;
  synopsis?: string;
  genres?: string[];
  bestQuality: string;
  totalSeeders: number;
  sourceCount: number;
  sites: SourceSite[];
  sources: TorrentSource[];
  latestAt: string;
}

export interface CategorizedFeedsResponse {
  category: MediaCategory;
  updatedAt: string;
  items: OrganizedMediaItem[];
  buckets: {
    trending: OrganizedMediaItem[];
    latest: OrganizedMediaItem[];
    uhd4k: OrganizedMediaItem[];
    hd1080p: OrganizedMediaItem[];
    batches: OrganizedMediaItem[];
  };
}
