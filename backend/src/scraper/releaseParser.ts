import { AudioType, MediaCategory, ParsedRelease } from "../types.js";

const RESOLUTION_REGEX = /\b(2160p|4k|1080p|720p|480p|360p)\b/i;
const CODEC_REGEX = /\b(av1|hevc|x265|h\.?265|x264|h\.?264|vp9)\b/i;
const SOURCE_REGEX = /\b(remux|blu-?ray|bdrip|bdremux|web-?dl|webrip|hdtv|dvdrip|cam|ts)\b/i;
const YEAR_REGEX = /(?:^|[\s.(\[])((?:19|20)\d{2})(?:$|[\s.)\]])/g;
const SEASON_EP_REGEX = /\bS(\d{1,2})E(\d{1,4})(?:-E?(\d{1,4}))?\b/i;
const SEASON_ONLY_REGEX = /\b(?:S|Season\s*)(\d{1,2})\b/i;
const EP_ONLY_REGEX = /(?:\s-\s|\bE|Ep\.?\s?)(\d{1,4})(?:v\d)?(?:\b|\s|\[|\()/i;
const EP_RANGE_REGEX = /\b(\d{1,3})\s?-\s?(\d{1,3})\b/;
const GROUP_BRACKET_REGEX = /^\[([^\]]+)\]/;
const GROUP_SUFFIX_REGEX = /-([A-Za-z0-9_]+)(?:\.[a-z0-9]{2,4})?$/;

/**
 * Extracts a 40-char hex or 32-char base32 infoHash from a magnet URI.
 */
export function extractInfoHash(magnet?: string): string | undefined {
  if (!magnet) return undefined;
  const match = magnet.match(/xt=urn:btih:([a-zA-Z0-9]{32,40})/i);
  return match ? match[1].toLowerCase() : undefined;
}

/**
 * Converts a human-readable size string (e.g. "1.45 GiB", "720 MB") to bytes.
 */
export function parseSizeToBytes(sizeStr: string): number {
  const match = sizeStr.trim().match(/([\d.]+)\s*(TiB|TB|GiB|GB|MiB|MB|KiB|KB|B)/i);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  const multipliers: Record<string, number> = {
    B: 1,
    KB: 1024,
    KIB: 1024,
    MB: 1024 ** 2,
    MIB: 1024 ** 2,
    GB: 1024 ** 3,
    GIB: 1024 ** 3,
    TB: 1024 ** 4,
    TIB: 1024 ** 4,
  };
  return Math.round(val * (multipliers[unit] || 1));
}

/**
 * Normalizes a title into a deterministic canonical key for deduplication and grouping.
 */
export function buildCanonicalKey(cleanTitle: string, category: MediaCategory, year?: number): string {
  const slug = cleanTitle
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
  return year && category === "movie" ? `${category}:${slug}:${year}` : `${category}:${slug}`;
}

/**
 * Parses a raw torrent/release title into structured metadata for categorization and matching.
 */
export function parseReleaseTitle(rawTitle: string, category: MediaCategory): ParsedRelease {
  let working = rawTitle.trim();

  // Extract release group
  let releaseGroup: string | undefined;
  const bracketGroup = working.match(GROUP_BRACKET_REGEX);
  if (bracketGroup) {
    releaseGroup = bracketGroup[1].trim();
    working = working.slice(bracketGroup[0].length).trim();
  } else {
    const suffixGroup = working.match(GROUP_SUFFIX_REGEX);
    if (suffixGroup && !RESOLUTION_REGEX.test(suffixGroup[1])) {
      releaseGroup = suffixGroup[1];
    }
  }

  // Extract resolution, codec, source
  const resMatch = working.match(RESOLUTION_REGEX);
  const resolution = resMatch
    ? resMatch[1].toLowerCase() === "4k"
      ? "2160p"
      : resMatch[1].toLowerCase()
    : "Unknown";

  const codecMatch = working.match(CODEC_REGEX);
  const codec = codecMatch ? codecMatch[1].toUpperCase().replace(".", "") : "Unknown";

  const srcMatch = working.match(SOURCE_REGEX);
  const source = srcMatch ? srcMatch[1].toUpperCase() : "WEB";

  // Audio / Sub detection
  let audioType: AudioType = category === "anime" ? "sub" : "dub";
  if (/\b(dual[-.\s]?audio|multi[-.\s]?audio)\b/i.test(working)) {
    audioType = "dual";
  } else if (/\b(eng[-.\s]?dub|dubbed|\bdub\b)\b/i.test(working)) {
    audioType = "dub";
  } else if (/\b(raw|jpn)\b/i.test(working) && !/\bsub\b/i.test(working)) {
    audioType = "raw";
  } else if (/\b(multi[-.\s]?sub|eng[-.\s]?sub|subbed)\b/i.test(working)) {
    audioType = "sub";
  }

  // Season & Episode extraction
  let season: number | undefined;
  let episode: number | undefined;
  let episodeRange: string | undefined;
  let isBatch = /\b(batch|complete|season\s*\d+|s\d{1,2}\s*complete)\b/i.test(working);

  const seMatch = working.match(SEASON_EP_REGEX);
  if (seMatch) {
    season = parseInt(seMatch[1], 10);
    episode = parseInt(seMatch[2], 10);
    if (seMatch[3]) {
      episodeRange = `${seMatch[2]}-${seMatch[3]}`;
      isBatch = true;
    }
  } else {
    const sMatch = working.match(SEASON_ONLY_REGEX);
    if (sMatch) {
      season = parseInt(sMatch[1], 10);
      isBatch = true;
    }
    const rangeMatch = working.match(EP_RANGE_REGEX);
    if (rangeMatch && !YEAR_REGEX.test(rangeMatch[0])) {
      episodeRange = `${rangeMatch[1]}-${rangeMatch[2]}`;
      isBatch = true;
    } else {
      const epMatch = working.match(EP_ONLY_REGEX);
      if (epMatch) {
        const parsedEp = parseInt(epMatch[1], 10);
        if (parsedEp > 0 && parsedEp < 1900) {
          episode = parsedEp;
        }
      }
    }
  }

  // Year extraction (last 4-digit year outside resolution)
  let year: number | undefined;
  const yearMatches = [...working.matchAll(YEAR_REGEX)];
  if (yearMatches.length > 0) {
    const lastYear = parseInt(yearMatches[yearMatches.length - 1][1], 10);
    if (lastYear >= 1950 && lastYear <= 2030) {
      year = lastYear;
    }
  }

  // Clean title by stripping technical tags, brackets, and episode markers
  let clean = working
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*(?:1080p|720p|480p|2160p|4k|x264|x265|hevc|av1|aac|flac|web|bluray|dual|sub|dub)[^)]*\)/gi, " ")
    .replace(SEASON_EP_REGEX, " ")
    .replace(/\b(?:S|Season\s*)\d{1,2}\b/gi, " ")
    .replace(/\s-\s\d{1,4}(?:v\d)?\b.*$/, " ")
    .replace(RESOLUTION_REGEX, " ")
    .replace(CODEC_REGEX, " ")
    .replace(SOURCE_REGEX, " ")
    .replace(/\b(dual[-.\s]?audio|multi[-.\s]?sub|complete|batch|repack|proper|uncensored|10bit|hdr|dv|ddp5\.1|aac|flac)\b/gi, " ");

  if (year) {
    clean = clean.replace(new RegExp(`\\(?${year}\\)?`, "g"), " ");
  }
  if (releaseGroup && !bracketGroup) {
    clean = clean.replace(new RegExp(`-${releaseGroup.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), " ");
  }

  clean = clean
    .replace(/[._]/g, " ")
    .replace(/\s+-\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) {
    clean = rawTitle.replace(/\[[^\]]*\]/g, "").trim() || rawTitle;
  }

  const canonicalKey = buildCanonicalKey(clean, category, year);

  return {
    cleanTitle: clean,
    canonicalKey,
    year,
    season,
    episode,
    episodeRange,
    resolution,
    source,
    codec,
    audioType,
    releaseGroup,
    isBatch,
  };
}
