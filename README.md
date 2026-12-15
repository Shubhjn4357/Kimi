# Kimi — Full-Stack Streaming & Media Discovery

**Kimi** is a unified, zero-backend-required streaming, indexing, and media discovery web application built with **Next.js 15 (App Router)**, **React 19**, **Tailwind CSS v4**, and **OpenNext for Cloudflare Workers**, backed by **Cloudflare D1 + Drizzle ORM**.

It combines official metadata providers (**MyAnimeList / Jikan**, **AniList**, **TMDB**, **Cinemeta**) with real-time multi-source indexing (**Anikoto**, **Kimi Direct MP4**, **Torrentio**, **Nyaa.si**, **EXT.to**, **1337x**, **PirateBay**, **Kayoanime**) and automatic deduplication, quality ranking, and broken-link recovery.

---

## Features

- **Swipeable Hero Spotlight Carousel:** Multi-slide hero carousel across **Anime**, **Movies**, and **TV Series** with touch/pointer swipe, arrow controls, and auto-rotation.
- **Persistent Cloudflare D1 Cache (Drizzle ORM):** Stores categorized feeds and title sources in `kimi_feeds` and `kimi_media` SQLite tables so repeated visits load instantly without re-scraping.
- **Automatic Broken-Link Re-Scrape:** Verifies HTTP source links on page load and automatically re-scrapes fresh working links if any cached link is dead.
- **Multi-Source Streaming & Downloads:**
  - **Anime:** Anikoto catalog (`Home`, `Updated`, `Added`, `Popular`, `Upcoming`, `Ongoing`, `Completed`, `Types`, `A–Z List`) + live `SUB`/`DUB` stream servers + `Nyaa.si` / `Kayoanime` / `EXT.to` sources.
  - **Movies & TV Series:** Direct MP4 streams & multi-resolution downloads (`360p`, `480p`, `1080p`, `4K`) + `Torrentio` / `YTS` / `PirateBay` / `1337x` / `EXT.to` magnet & `.torrent` links.
- **Dynamic Skeleton Loading:** Responsive skeleton placeholders across Home, Discover, and detail source panels.
- **Watchlist & Continue Watching:** Local persistence for watch progress, episode tracking, and saved titles.

---

## Tech Stack

- **Frontend / Edge API:** Next.js 15, React 19, TypeScript, Tailwind CSS v4, Framer Motion
- **Deployment Target:** Cloudflare Workers via `@opennextjs/cloudflare` (`web/wrangler.jsonc`)
- **Database & ORM:** Cloudflare D1 (SQLite) + `drizzle-orm/d1` (`web/src/lib/kimi/schema.ts`, `web/src/lib/kimi/db.ts`)
- **Optional External Backend:** `backend/` (Hono + Obscura) if `BACKEND_URL` is configured

---

## Project Structure

```text
openScreen/
├── web/                              # Next.js 15 App Router + OpenNext Cloudflare Worker
│   ├── migrations/
│   │   └── 0001_kimi_cache.sql       # D1 SQLite schema (kimi_feeds, kimi_media)
│   ├── src/
│   │   ├── api/                      # Client API helpers (kimi, mal, tmdb, anikoto, jikan)
│   │   ├── app/api/kimi/[...path]/   # Edge API route handler (feeds, search, sources, anikoto)
│   │   ├── components/               # Reusable UI (HeroBanner, Carousel, TorrentSourcesPanel, Skeletons)
│   │   ├── lib/kimi/                 # Scrapers, Drizzle D1 cache, organizer, release parser
│   │   └── views/                    # Home, Discover, Search, Details, Watch, Watchlist
│   ├── drizzle.config.ts
│   └── wrangler.jsonc                # Cloudflare Worker + D1 binding config
└── backend/                          # Optional standalone Node/Hono + Obscura service
```

---

## Edge API Endpoints (`/api/kimi/*`)

| Endpoint | Description |
| :--- | :--- |
| `GET /api/kimi/health` | Health & edge mode status |
| `GET /api/kimi/feeds/all?category=anime\|movie\|tv` | Cache-first categorized trending/latest/4K/batch feeds |
| `GET /api/kimi/search?q=...&category=...` | Deduplicated multi-source search with metadata enrichment |
| `GET /api/kimi/sources?title=...&category=...` | Ranked stream, direct MP4, `.torrent`, and magnet sources (auto-verifies links) |
| `GET /api/kimi/anikoto/catalog?section=...&page=1` | Anikoto catalog sections (`updated`, `added`, `popular`, `upcoming`, `ongoing`, `completed`, `type/*`, `az-list/all`) |
| `GET /api/kimi/anikoto/watch?slug=...&ep=1` | Resolves episode list and `SUB`/`DUB` stream servers |

---

## Local Development & Cloudflare Deployment

```bash
# Install dependencies (from repo root)
npm install

# Run web dev server
npm --workspace=web run dev

# Type-check & build Cloudflare Worker bundle
npm --workspace=web run lint
npm --workspace=web run build:cf

# Deploy to Cloudflare Workers
npm --workspace=web run deploy
```

### Cloudflare D1 & Environment Variables

In `web/wrangler.jsonc`, the D1 binding `DB` is configured for `kimi-db`. Optionally configure in Cloudflare Workers **Variables and Secrets**:

- `KIMI_FEED_TTL_MS` — Feed cache refresh interval in ms (default `21600000` = 6 hours)
- `KIMI_SOURCES_TTL_MS` — Title sources cache refresh interval in ms (default `43200000` = 12 hours)
- `KIMI_API_KEY` — Optional API key required via `x-kimi-key` / `Authorization: Bearer`
- `TMDB_API_KEY` — Optional custom TMDB API key
