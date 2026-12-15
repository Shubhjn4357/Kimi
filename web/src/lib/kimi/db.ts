import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";
import { kimiFeeds, kimiMedia } from "./schema";
import { CategorizedFeedsResponse, MediaCategory, TorrentSource } from "./types";

export const FEED_TTL_MS = Number(process.env.KIMI_FEED_TTL_MS || 6 * 60 * 60 * 1000);
export const SOURCES_TTL_MS = Number(process.env.KIMI_SOURCES_TTL_MS || 12 * 60 * 60 * 1000);

let schemaReady = false;

async function getDrizzleDb() {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const rawD1 = (ctx?.env as Record<string, unknown> | undefined)?.DB as
      | Parameters<typeof drizzle>[0] & { exec?: (q: string) => Promise<unknown> }
      | undefined;
    if (!rawD1) return null;

    if (!schemaReady && typeof rawD1.exec === "function") {
      await rawD1.exec(
        `CREATE TABLE IF NOT EXISTS kimi_feeds (category TEXT PRIMARY KEY, payload_json TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS kimi_media (cache_key TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, mal_id INTEGER, tmdb_id INTEGER, anilist_id INTEGER, imdb_id TEXT, metadata_json TEXT NOT NULL, sources_json TEXT NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, is_healthy INTEGER NOT NULL DEFAULT 1, last_checked_at INTEGER NOT NULL DEFAULT 0);`
      );
      schemaReady = true;
    }

    return drizzle(rawD1, { schema });
  } catch {
    return null;
  }
}

export async function getCachedFeedFromDb(
  category: MediaCategory
): Promise<{ data: CategorizedFeedsResponse; expired: boolean } | null> {
  const db = await getDrizzleDb();
  if (!db) return null;
  try {
    const rows = await db
      .select()
      .from(kimiFeeds)
      .where(eq(kimiFeeds.category, category))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const data = JSON.parse(row.payloadJson) as CategorizedFeedsResponse;
    return { data, expired: Date.now() > Number(row.expiresAt) };
  } catch {
    return null;
  }
}

export async function saveFeedToDb(category: MediaCategory, data: CategorizedFeedsResponse): Promise<void> {
  const db = await getDrizzleDb();
  if (!db) return;
  const now = Date.now();
  try {
    await db
      .insert(kimiFeeds)
      .values({
        category,
        payloadJson: JSON.stringify(data),
        updatedAt: now,
        expiresAt: now + FEED_TTL_MS,
      })
      .onConflictDoUpdate({
        target: kimiFeeds.category,
        set: {
          payloadJson: JSON.stringify(data),
          updatedAt: now,
          expiresAt: now + FEED_TTL_MS,
        },
      });
  } catch {
    // Ignore D1 write errors
  }
}

export async function getCachedSourcesFromDb(
  cacheKey: string
): Promise<{ sources: TorrentSource[]; isHealthy: boolean; expired: boolean } | null> {
  const db = await getDrizzleDb();
  if (!db) return null;
  try {
    const rows = await db
      .select()
      .from(kimiMedia)
      .where(eq(kimiMedia.cacheKey, cacheKey))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      sources: JSON.parse(row.sourcesJson) as TorrentSource[],
      isHealthy: Number(row.isHealthy) === 1,
      expired: Date.now() > Number(row.expiresAt),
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
  const db = await getDrizzleDb();
  if (!db) return;
  const now = Date.now();
  const payload = JSON.stringify(params.sources);
  try {
    await db
      .insert(kimiMedia)
      .values({
        cacheKey: params.cacheKey,
        category: params.category,
        title: params.title,
        metadataJson: "{}",
        sourcesJson: payload,
        updatedAt: now,
        expiresAt: now + SOURCES_TTL_MS,
        isHealthy: 1,
        lastCheckedAt: now,
      })
      .onConflictDoUpdate({
        target: kimiMedia.cacheKey,
        set: {
          sourcesJson: payload,
          updatedAt: now,
          expiresAt: now + SOURCES_TTL_MS,
          isHealthy: 1,
          lastCheckedAt: now,
        },
      });
  } catch {
    // Ignore D1 write errors
  }
}

export async function markMediaHealthInDb(cacheKey: string, isHealthy: boolean): Promise<void> {
  const db = await getDrizzleDb();
  if (!db) return;
  try {
    await db
      .update(kimiMedia)
      .set({ isHealthy: isHealthy ? 1 : 0, lastCheckedAt: Date.now() })
      .where(eq(kimiMedia.cacheKey, cacheKey));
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
