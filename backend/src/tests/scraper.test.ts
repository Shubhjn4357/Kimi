import test from "node:test";
import assert from "node:assert/strict";
import { parseReleaseTitle, extractInfoHash } from "../scraper/releaseParser.js";
import { parseNyaaHtml } from "../scraper/sources/nyaa.js";
import { parseExtHtml } from "../scraper/sources/ext.js";
import { buildCategorizedBuckets, deduplicateAndOrganize } from "../services/organizer.js";
import { RawScrapedItem } from "../types.js";

test("parseReleaseTitle parses anime release with group, episode, resolution, and dual audio", () => {
  const parsed = parseReleaseTitle("[EMBER] Solo Leveling - 12 (1080p HEVC Dual Audio).mkv", "anime");
  assert.equal(parsed.releaseGroup, "EMBER");
  assert.equal(parsed.cleanTitle, "Solo Leveling");
  assert.equal(parsed.episode, 12);
  assert.equal(parsed.resolution, "1080p");
  assert.equal(parsed.codec, "HEVC");
  assert.equal(parsed.audioType, "dual");
});

test("parseReleaseTitle parses movie 4K release and TV S02E04", () => {
  const movie = parseReleaseTitle("Dune.Part.Two.2024.2160p.WEB-DL.H265-FLUX.mkv", "movie");
  assert.equal(movie.cleanTitle, "Dune Part Two");
  assert.equal(movie.year, 2024);
  assert.equal(movie.resolution, "2160p");

  const tv = parseReleaseTitle("Severance.S02E04.1080p.WEB-DL.x264-NTb.mkv", "tv");
  assert.equal(tv.cleanTitle, "Severance");
  assert.equal(tv.season, 2);
  assert.equal(tv.episode, 4);
  assert.equal(tv.resolution, "1080p");
});

test("parseNyaaHtml extracts title, magnet, size, seeders, and leechers", () => {
  const html = `
    <table class="torrent-list">
      <tbody>
        <tr>
          <td><a href="/?c=1_2">Anime</a></td>
          <td><a href="/view/123" title="[SubsPlease] Dandadan - 05 (1080p)">[SubsPlease] Dandadan - 05 (1080p)</a></td>
          <td><a href="magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567">M</a></td>
          <td>1.4 GiB</td>
          <td data-timestamp="1730000000">2024-10-27</td>
          <td>450</td>
          <td>32</td>
        </tr>
      </tbody>
    </table>
  `;
  const items = parseNyaaHtml(html, "anime");
  assert.equal(items.length, 1);
  assert.equal(items[0].site, "nyaa");
  assert.equal(items[0].seeders, 450);
  assert.equal(extractInfoHash(items[0].magnet), "0123456789abcdef0123456789abcdef01234567");
});

test("parseExtHtml extracts movie/tv rows from ext.to markup", () => {
  const html = `
    <table class="table-striped">
      <tbody>
        <tr>
          <td><a class="torrent-title-link" href="/dune-2-t100/">Dune Part Two 2024 1080p BluRay x264</a></td>
          <td><a href="magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">Magnet</a></td>
          <td>2.8 GB</td>
          <td class="text-success">920</td>
          <td class="text-danger">45</td>
        </tr>
      </tbody>
    </table>
  `;
  const items = parseExtHtml(html, "movie");
  assert.equal(items.length, 1);
  assert.equal(items[0].site, "ext");
  assert.equal(items[0].seeders, 920);
  assert.equal(items[0].size, "2.8 GB");
});

test("deduplicateAndOrganize deduplicates same infoHash across nyaa and ext and groups by title", () => {
  const raw: RawScrapedItem[] = [
    {
      site: "nyaa",
      rawTitle: "[SubsPlease] Dandadan - 05 (1080p)",
      category: "anime",
      magnet: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
      size: "1.4 GiB",
      sizeBytes: 1503238553,
      seeders: 300,
      leechers: 10,
      publishedAt: "2026-12-15T10:00:00Z",
    },
    {
      site: "ext",
      rawTitle: "[SubsPlease] Dandadan - 05 (1080p)",
      category: "anime",
      magnet: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
      size: "1.4 GiB",
      sizeBytes: 1503238553,
      seeders: 500,
      leechers: 20,
      publishedAt: "2026-12-15T10:05:00Z",
    },
    {
      site: "nyaa",
      rawTitle: "[EMBER] Dandadan - 05 (720p HEVC)",
      category: "anime",
      magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      size: "450 MiB",
      sizeBytes: 471859200,
      seeders: 120,
      leechers: 5,
      publishedAt: "2026-12-15T11:00:00Z",
    },
  ];

  const organized = deduplicateAndOrganize(raw, "anime");
  assert.equal(organized.length, 1);
  assert.equal(organized[0].title, "Dandadan");
  assert.equal(organized[0].sourceCount, 2); // Deduplicated 3 -> 2 unique infoHashes
  assert.equal(organized[0].totalSeeders, 620); // 500 (max of dup) + 120
  assert.equal(organized[0].bestQuality, "1080p");

  const res = buildCategorizedBuckets(organized, "anime");
  assert.equal(res.buckets.trending.length, 1);
  assert.equal(res.buckets.hd1080p.length, 1);
});
