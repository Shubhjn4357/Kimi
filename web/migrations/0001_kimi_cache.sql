CREATE TABLE IF NOT EXISTS kimi_feeds (
  category TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kimi_media (
  cache_key TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  mal_id INTEGER,
  tmdb_id INTEGER,
  anilist_id INTEGER,
  imdb_id TEXT,
  metadata_json TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  is_healthy INTEGER NOT NULL DEFAULT 1,
  last_checked_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_kimi_media_category ON kimi_media(category);
CREATE INDEX IF NOT EXISTS idx_kimi_media_expires ON kimi_media(expires_at);
