import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const kimiFeeds = sqliteTable("kimi_feeds", {
  category: text("category").primaryKey(),
  payloadJson: text("payload_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const kimiMedia = sqliteTable("kimi_media", {
  cacheKey: text("cache_key").primaryKey(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  malId: integer("mal_id"),
  tmdbId: integer("tmdb_id"),
  anilistId: integer("anilist_id"),
  imdbId: text("imdb_id"),
  metadataJson: text("metadata_json").notNull(),
  sourcesJson: text("sources_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  isHealthy: integer("is_healthy").notNull().default(1),
  lastCheckedAt: integer("last_checked_at").notNull().default(0),
});
