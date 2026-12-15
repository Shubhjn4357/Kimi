import { getCloudflareContext } from "@opennextjs/cloudflare";
import { CategorizedFeedsResponse, MediaCategory, TorrentSource } from "./types";

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatement;
  exec(query: string): Promise<unknown>;
}

export const FEED_TTL_MS = Number(process.env.KIMI_FEED_TTL_MS || 6 * 60 * 60 * 1000);
export const SOURCES_TTL_MS = Number(process.env.KIMI_SOURCES_TTL_MS || 12 * 60 * 60 * 1000);

let schemaReady = false;

async function getD1(): Promise<D1DatabaseLike | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const db = (ctx?.env as Record<string, unknown> | undefined)?.DB as D1DatabaseLike | undefined;
    if (!db) return null;
    if (!schemaReady) {
      await db.exec(
        `CREATE TABLE IF NOT EXISTS kimi_feeds (category TEXT PRIMARY KEY, payload_json TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS kimi_media (cache_key TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, mal_id INTEGER, tmdb_id INTEGER, anilist_id INTEGER, imdb_id TEXT, metadata_json TEXT NOT NULL, sources_json TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, is_healthy INTEGER NOT NULL DEFAULT 1, last_checked_at INTEGER NOT NULL DEFAULT 0);`
      );
      schemaReady = true;
    }
    return db;
  } catch {
    return null;
  }
}

export async function getCachedFeedFromDb(
  category: MediaCategory
): Promise<{ data: CategorizedFeedsResponse; expired: boolean } | null> {
  const db = await getD1();
  if (!db) return null;
  try {
    const row = await db
      .prepare("SELECT payload_json, expires_at FROM kimi_feeds WHERE category = ?")
      .bind(category)
      .first<{ payload_json: string; expires_at: number }>();
    if (!row) return null;
    const data = JSON.parse(row.payload_json) as CategorizedFeedsResponse;
    return { data, expired: Date.now() > Number(row.expires_at) };
  } catch {
    return null;
  }
}

export async function saveFeedToDb(category: MediaCategory, data: CategorizedFeedsResponse): Promise<void> {
  const db = await getD1();
  if (!db) return;
  const now = Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO kimi_feeds (category, payload_json, updated_at, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(category) DO UPDATE SET
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at`
      )
      .bind(category, JSON.stringify(data), now, now + FEED_TTL_MS)
      .run();
  } catch {
    // Ignore D1 write errors
  }
}

export async function getCachedSourcesFromDb(
  cacheKey: string
): Promise<{ sources: TorrentSource[]; isHealthy: boolean; expired: boolean } | null> {
  const db = await getD1();
  if (!db) return null;
  try {
    const row = await db
      .prepare("SELECT sources_json, expires_at, is_healthy FROM kimi_media WHERE cache_key = ?")
      .bind(cacheKey)
      .first<{ sources_json: string; expires_at: number; is_healthy: number }>();
    if (!row) return null;
    return {
      sources: JSON.parse(row.sources_json) as TorrentSource[],
      isHealthy: Number(row.is_healthy) === 1,
      expired: Date.now() > Number(row.expires_at),
    };
  } catch {
    return null;
  }
}

export async function saveSourcesToDb(params: {
  cacheKey: string;
  category: MediaCategory;
  title: string;
  sources: TorrentSource[];
}): Promise<void> {
  const db = await getD1();
  if (!db) return;
  const now = Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO kimi_media (cache_key, category, title, metadata_json, sources_json, updated_at, expires_at, is_healthy, last_checked_at)
         VALUES (?, ?, ?, '{}', ?, ?, ?, 1, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           sources_json = excluded.sources_json,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at,
           is_healthy = 1,
           last_checked_at = excluded.last_checked_at`
      )
      .bind(params.cacheKey, params.category, params.title, JSON.stringify(params.sources), now, now + SOURCES_TTL_MS, now)
      .run();
  } catch {
    // Ignore D1 write errors
  }
}

export async function markMediaHealthInDb(cacheKey: string, isHealthy: boolean): Promise<void> {
  const db = await getD1();
  if (!db) return;
  try {
    await db
      .prepare("UPDATE kimi_media SET is_healthy = ?, last_checked_at = ? WHERE cache_key = ?")
      .bind(isHealthy ? 1 : 0, Date.now(), cacheKey)
      .run();
  } catch {
    // Ignore D1 errors
  }
}

/** Check up to 3 HTTP URLs from sources; returns true if all tested links respond < 400. */
export async function checkSourceLinksHealth(sources: TorrentSource[]): Promise<boolean> {
  const urls = sources
    .map((s) => s.downloadUrl || s.torrentUrl)
    .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
    .slice(0, 3);
  if (urls.length === 0) return true;

  const checks = await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(2500), redirect: "follow" });
        return res.status < 400 || res.status === 405;
      } catch {
        return false;
      }
    })
  );
  return checks.every(Boolean);
}
