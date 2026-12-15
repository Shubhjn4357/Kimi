# kimi API Documentation (AI-Agent & App Integration Guide)

Base URL (Local): `http://localhost:4000/api/kimi`  
Base URL (Production): `https://<your-space>.hf.space/api/kimi`

This API exposes **Obscura**-powered scraping from `nyaa.si` and `ext.to`, automatic release parsing, `infoHash` deduplication, categorized `trending` / `latest` / `4K` / `batches` feeds, and an internal **WebTorrent HTTP Range Stream** endpoint.

---

## 1. Authentication & Client Protection

When `KIMI_API_SECRET` (or `KIMI_API_SECRETS`) is configured on the server, all endpoints except `/health` and `/docs` require authentication.

### Option A: Direct Secret Header (Simple)
Send one of:
- `X-Kimi-Key: <KIMI_API_SECRET>`
- `Authorization: Bearer <KIMI_API_SECRET>`
- Query param `?key=<KIMI_API_SECRET>` (useful for `<video src="...">` tags where custom headers cannot be set)

### Option B: HMAC-SHA256 Signed Request (Recommended — Secret Never Sent Over Wire)
Compute `signature = hex(HMAC_SHA256(secret, "${timestamp}:${METHOD}:${path}"))` where:
- `timestamp`: Unix epoch in milliseconds (or seconds), valid within `±5 minutes`
- `METHOD`: Uppercase HTTP method (e.g. `GET`)
- `path`: Request path starting with `/api/kimi/...` (without query string)

Send headers:
- `X-Kimi-Timestamp: <timestamp>`
- `X-Kimi-Signature: <signature>`

### Client Attestation (Site URL & Android APK Fingerprint)
- **Web Apps:** Server checks `Origin` against `KIMI_ALLOWED_ORIGINS` (comma-separated, e.g. `https://myapp.pages.dev,http://localhost:3000`).
- **Android APKs:** Send `X-APK-Fingerprint: <SHA256_CERT_FINGERPRINT>` (e.g. `AB:CD:12:...` or `ABCD12...`). Server normalizes colons/case and checks against `KIMI_ALLOWED_APK_FINGERPRINTS`.
- **Strict Mode (`KIMI_REQUIRE_CLIENT_ATTESTATION=true`):** Rejects requests that lack a matching `Origin` or `X-APK-Fingerprint`, even if the secret key is valid.

### Error Codes
- `401 Unauthorized`: Missing or invalid `X-Kimi-Key` / `X-Kimi-Signature`
- `403 Forbidden`: `Origin` or `X-APK-Fingerprint` not in allowlist
- `429 Too Many Requests`: Rate limit exceeded (check `Retry-After` header)

---

## 2. Endpoints

### `GET /api/kimi/health` *(Public)*
Returns server status, Obscura binary availability, and WebTorrent stats.
```json
{
  "app": "kimi",
  "status": "ok",
  "authEnabled": true,
  "obscura": { "installed": true, "binaryPath": "..." },
  "stream": { "activeTorrents": 0, "downloadSpeed": 0, "uploadSpeed": 0, "ratio": 0 },
  "timestamp": "2026-12-15T07:00:00.000Z"
}
```

### `GET /api/kimi/feeds/all?category=anime|movie|tv&refresh=false`
Returns all deduplicated & organized items plus pre-arranged workflow buckets.
- **Query Params:**
  - `category`: `anime` (default), `movie`, or `tv`
  - `refresh`: `true` to bypass the 15-minute cache
- **Response:**
```json
{
  "category": "anime",
  "updatedAt": "2026-12-15T07:00:00.000Z",
  "items": [ ... ],
  "buckets": {
    "trending": [ ... ],
    "latest": [ ... ],
    "uhd4k": [ ... ],
    "hd1080p": [ ... ],
    "batches": [ ... ]
  }
}
```

### `GET /api/kimi/feeds/trending?category=anime|movie|tv`
Returns top trending items sorted by total seeders across `nyaa.si` and `ext.to`.

### `GET /api/kimi/feeds/latest?category=anime|movie|tv`
Returns newest scraped releases sorted by publish timestamp.

### `GET /api/kimi/search?q=<query>&category=all|anime|movie|tv`
Searches `nyaa.si` and `ext.to`, deduplicates by `infoHash`, and groups releases by canonical title.

### `GET /api/kimi/sources?title=<title>&category=anime|movie|tv&season=1&episode=1`
Finds ranked `TorrentSource[]` for a specific movie, TV episode, or anime episode.

### `GET /api/kimi/stream/info?magnet=<uri>`
Attaches the magnet to WebTorrent and returns peer count, progress, and file list (for season packs).

### `GET /api/kimi/stream?magnet=<uri>&file=<index>`
Streams the video file via HTTP `206 Partial Content` byte-range requests (directly playable in `<video>`, ExoPlayer, Media3, or VLC).

---

## 3. Data Models

### `OrganizedMediaItem`
```ts
{
  id: string;              // Canonical key e.g. "anime:dandadan"
  canonicalKey: string;
  title: string;           // Clean normalized title
  category: "anime" | "movie" | "tv";
  year?: number;
  tmdbId?: number;
  malId?: number;
  poster?: string;
  backdrop?: string;
  score?: number | string;
  bestQuality: string;     // "2160p" | "1080p" | "720p" | ...
  totalSeeders: number;
  sourceCount: number;
  sites: ("nyaa" | "ext")[];
  sources: TorrentSource[];
  latestAt: string;
}
```

### `TorrentSource`
```ts
{
  id: string;
  site: "nyaa" | "ext";
  rawTitle: string;
  parsed: {
    cleanTitle: string;
    year?: number;
    season?: number;
    episode?: number;
    resolution: string;
    source: string;
    codec: string;
    audioType: "sub" | "dub" | "dual" | "raw";
    releaseGroup?: string;
    isBatch: boolean;
  };
  magnet?: string;
  infoHash?: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  publishedAt: string;
  qualityScore: number;
}
```

---

## 4. Client Integration Snippets

### TypeScript / Web (HMAC Signed)
```ts
async function kimiFetch(baseUrl: string, path: string, secret: string) {
  const ts = Date.now().toString();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(`${ts}:GET:${path}`));
  const sig = Array.from(new Uint8Array(sigBuf)).map(b => b.toString(16).padStart(2, "0")).join("");

  const res = await fetch(`${baseUrl}${path}`, {
    headers: { "X-Kimi-Timestamp": ts, "X-Kimi-Signature": sig },
  });
  return res.json();
}
```

### Android (Kotlin + OkHttp + APK Fingerprint)
```kotlin
val request = Request.Builder()
    .url("https://your-space.hf.space/api/kimi/feeds/trending?category=anime")
    .addHeader("X-Kimi-Key", BuildConfig.KIMI_API_SECRET)
    .addHeader("X-APK-Fingerprint", getAppSha256Fingerprint(context))
    .build()
```
