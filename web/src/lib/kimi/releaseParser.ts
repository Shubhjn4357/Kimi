import { AudioType, MediaCategory, ParsedRelease } from "./types";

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

export function extractInfoHash(magnet?: string): string | undefined {
  if (!magnet) return undefined;
  const match = magnet.match(/xt=urn:btih:([a-zA-Z0-9]{32,40})/i);
  return match ? match[1].toLowerCase() : undefined;
}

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

export function buildCanonicalKey(cleanTitle: string, category: MediaCategory, year?: number): string {
  const slug = cleanTitle
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
  return year && category === "movie" ? `${category}:${slug}:${year}` : `${category}:${slug}`;
}

export function parseReleaseTitle(rawTitle: string, category: MediaCategory): ParsedRelease {
  let working = rawTitle.trim();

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
        if (parsedEp > 0 && parsedEp < 1900) episode = parsedEp;
      }
    }
  }

  let year: number | undefined;
  const yearMatches = [...working.matchAll(YEAR_REGEX)];
  if (yearMatches.length > 0) {
    const lastYear = parseInt(yearMatches[yearMatches.length - 1][1], 10);
    if (lastYear >= 1950 && lastYear <= 2030) year = lastYear;
  }

  let clean = working
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\([^)]*(?:1080p|720p|480p|2160p|4k|x264|x265|hevc|av1|aac|flac|web|bluray|dual|sub|dub|episode|series|ova|oad)[^)]*\)/gi, " ")
    .replace(/\s*\|\s*.*$/, " ")
    .replace(SEASON_EP_REGEX, " ")
    .replace(/\b(?:S|Season\s*)\d{1,2}\b/gi, " ")
    .replace(/\s-\s\d{1,4}(?:v\d)?\b.*$/, " ")
    .replace(/\s-\s*(?:EP?\s*)?\d{1,4}\b.*$/i, " ")
    .replace(RESOLUTION_REGEX, " ")
    .replace(CODEC_REGEX, " ")
    .replace(SOURCE_REGEX, " ")
    .replace(/\b(?:NF|CR|ADN|BILI|AMZN|DSNP|HIDIVE|TWITCH|ATVP|HMAX|PMTP)\b/g, " ")
    .replace(/\b(?:AAC\s*\d(?:\.\d|\s\d)?|DDP?\s*\d(?:\.\d|\s\d)?|FLAC|OPUS\s*\d?|AC3|EAC3|DTS|ATMOS)\b/gi, " ")
    .replace(/\b(dual[-.\s]?audio|dual|eng|vostfr|multi[-.\s]?sub|multi|complete|batch|repack|proper|uncensored|10bit|hdr|dv)\b/gi, " ")
    .replace(/\s+-[A-Za-z0-9_]+\s*$/, " ");

  if (year) clean = clean.replace(new RegExp(`\\(?${year}\\)?`, "g"), " ");
  if (releaseGroup && !bracketGroup) {
    clean = clean.replace(new RegExp(`-${releaseGroup.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), " ");
  }

  clean = clean.replace(/[._]/g, " ").replace(/\s+-\s*$/, "").replace(/\s+/g, " ").trim();
  if (!clean) clean = rawTitle.replace(/\[[^\]]*\]/g, "").trim() || rawTitle;

  return {
    cleanTitle: clean,
    canonicalKey: buildCanonicalKey(clean, category, year),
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
