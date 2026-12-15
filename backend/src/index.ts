import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { MediaCategory } from "./types.js";
import { getObscuraStatus } from "./scraper/obscura.js";
import { findSourcesForTitle, getCategorizedFeed, searchOrganizedMedia } from "./services/feeds.js";
import { getOrAddTorrent, getStreamStats, getVideoMimeType, selectVideoFile } from "./services/stream.js";
import { kimiAuthMiddleware, loadAuthConfig } from "./middleware/auth.js";
import { rateLimitMiddleware } from "./middleware/rateLimit.js";
import {
  AppClientType,
  createRegisteredApp,
  deleteRegisteredApp,
  listRegisteredApps,
  setRegisteredAppEnabled,
} from "./services/appsStore.js";

const app = new Hono();
const PORT = Number(process.env.PORT || process.env.KIMI_SERVER_PORT || 4000);

// Dynamic CORS based on KIMI_ALLOWED_ORIGINS (allows all in local dev if unset)
app.use(
  "/api/*",
  cors({
    origin: (origin) => {
      const { allowedOrigins } = loadAuthConfig();
      if (allowedOrigins.length === 0 || allowedOrigins.includes("*")) {
        return origin || "*";
      }
      return allowedOrigins.includes(origin) ? origin : "";
    },
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Kimi-Key",
      "X-Kimi-Signature",
      "X-Kimi-Timestamp",
      "X-APK-Fingerprint",
      "Range",
    ],
    exposeHeaders: ["Content-Range", "Accept-Ranges", "Content-Length", "X-RateLimit-Remaining"],
  })
);

app.use("/api/kimi/*", logger());
app.use("/api/kimi/*", rateLimitMiddleware());
app.use("/api/kimi/*", kimiAuthMiddleware());

/**
 * Health check reporting Obscura binary availability and WebTorrent stats.
 */
app.get("/api/kimi/health", async (c) => {
  const auth = loadAuthConfig();
  return c.json({
    app: "kimi",
    status: "ok",
    authEnabled: auth.secrets.length > 0,
    obscura: await getObscuraStatus(),
    stream: getStreamStats(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * Serves API documentation markdown for AI agents and developers.
 */
app.get("/api/kimi/docs", (c) => {
  const candidates = [
    path.resolve(process.cwd(), "API_DOCS.md"),
    path.resolve(process.cwd(), "../API_DOCS.md"),
  ];
  const docsPath = candidates.find((p) => fs.existsSync(p));
  if (docsPath) {
    return c.text(fs.readFileSync(docsPath, "utf-8"));
  }
  return c.json({ error: "API_DOCS.md not found" }, 404);
});

/**
 * Always-on SSE heartbeat stream so the Cloudflare frontend maintains a live connection.
 */
app.get("/api/kimi/events", async (c) => {
  const encoder = new TextEncoder();
  let intervalId: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = async () => {
        const payload = JSON.stringify({
          app: "kimi",
          status: "connected",
          uptimeSec: Math.round(process.uptime()),
          obscura: await getObscuraStatus(),
          stream: getStreamStats(),
          registeredApps: listRegisteredApps().length,
          timestamp: new Date().toISOString(),
        });
        controller.enqueue(encoder.encode(`event: heartbeat\ndata: ${payload}\n\n`));
      };

      await sendEvent();
      intervalId = setInterval(() => {
        sendEvent().catch(() => {});
      }, 20000);
    },
    cancel() {
      if (intervalId) clearInterval(intervalId);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});

/**
 * Lists registered external apps (Android APKs, Web Sites, AI Agents).
 */
app.get("/api/kimi/apps", (c) => {
  return c.json({ apps: listRegisteredApps() });
});

/**
 * Registers a new external app and returns its secret key and connection details.
 */
app.post("/api/kimi/apps", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    type?: AppClientType;
    origin?: string;
    apkFingerprint?: string;
    packageName?: string;
    customSecret?: string;
  };

  if (!body.name?.trim()) {
    return c.json({ error: "App name is required" }, 400);
  }
  const type: AppClientType =
    body.type === "android" || body.type === "web" || body.type === "agent" ? body.type : "agent";

  const created = createRegisteredApp({
    name: body.name,
    type,
    origin: body.origin,
    apkFingerprint: body.apkFingerprint,
    packageName: body.packageName,
    customSecret: body.customSecret,
  });

  return c.json({ app: created }, 201);
});

/**
 * Enables or disables a registered app.
 */
app.patch("/api/kimi/apps/:id", async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as { enabled?: boolean };
  const updated = setRegisteredAppEnabled(id, Boolean(body.enabled));
  if (!updated) return c.json({ error: "App not found" }, 404);
  return c.json({ app: updated });
});

/**
 * Revokes and deletes a registered app.
 */
app.delete("/api/kimi/apps/:id", (c) => {
  const ok = deleteRegisteredApp(c.req.param("id"));
  if (!ok) return c.json({ error: "App not found" }, 404);
  return c.json({ deleted: true });
});

/**
 * Proxies MyAnimeList API v2 requests with the configured client ID (for Cloudflare frontend).
 */
app.get("/api/kimi/proxy/mal/*", async (c) => {
  const subPath = c.req.path.replace(/^\/api\/kimi\/proxy\/mal/, "");
  const query = new URL(c.req.url).search;
  const target = `https://api.myanimelist.net/v2${subPath}${query}`;
  try {
    const res = await fetch(target, {
      signal: AbortSignal.timeout(8000),
      headers: {
        "X-MAL-CLIENT-ID": process.env.MAL_CLIENT_ID || "6114d00ca681b7701d1e15fe11a4987e",
        "User-Agent": "Mozilla/5.0",
      },
    });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("content-type") || "application/json" },
    });
  } catch (err) {
    return c.json({ error: "MAL Proxy Error", message: (err as Error).message }, 502);
  }
});

/**
 * Proxies TMDB v3 requests (for Cloudflare frontend when TMDB is routed through HF).
 */
app.get("/api/kimi/proxy/tmdb/*", async (c) => {
  const subPath = c.req.path.replace(/^\/api\/kimi\/proxy\/tmdb/, "");
  const urlObj = new URL(c.req.url);
  if (!urlObj.searchParams.has("api_key")) {
    urlObj.searchParams.set("api_key", process.env.TMDB_API_KEY || "4e44d9029b1270a757cddc766a1bcb63");
  }
  const target = `https://api.themoviedb.org/3${subPath}${urlObj.search}`;
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(8000) });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("content-type") || "application/json" },
    });
  } catch (err) {
    return c.json({ error: "TMDB Proxy Error", message: (err as Error).message }, 502);
  }
});

/**
 * Returns categorized feeds (trending, latest, 4K, 1080p, batches) for a media category.
 */
app.get("/api/kimi/feeds/all", async (c) => {
  const category = parseCategory(c.req.query("category"));
  const refresh = c.req.query("refresh") === "true";
  return c.json(await getCategorizedFeed(category, refresh));
});

/**
 * Returns top trending items for a category, scraped and deduplicated from nyaa.si & ext.to.
 */
app.get("/api/kimi/feeds/trending", async (c) => {
  const category = parseCategory(c.req.query("category"));
  const refresh = c.req.query("refresh") === "true";
  const feed = await getCategorizedFeed(category, refresh);
  return c.json({ category, updatedAt: feed.updatedAt, items: feed.buckets.trending });
});

/**
 * Returns latest scraped releases for a category.
 */
app.get("/api/kimi/feeds/latest", async (c) => {
  const category = parseCategory(c.req.query("category"));
  const refresh = c.req.query("refresh") === "true";
  const feed = await getCategorizedFeed(category, refresh);
  return c.json({ category, updatedAt: feed.updatedAt, items: feed.buckets.latest });
});

/**
 * Searches nyaa.si and ext.to, deduplicates, and returns arranged media groups.
 */
app.get("/api/kimi/search", async (c) => {
  const q = c.req.query("q") || "";
  const catParam = c.req.query("category");
  const category = catParam === "all" || !catParam ? "all" : parseCategory(catParam);
  const items = await searchOrganizedMedia(q, category);
  return c.json({ query: q, category, count: items.length, items });
});

/**
 * Finds ranked torrent sources for a specific movie, TV episode, or anime episode.
 */
app.get("/api/kimi/sources", async (c) => {
  const title = c.req.query("title") || "";
  if (!title.trim()) return c.json({ error: "Missing title query parameter" }, 400);

  const category = parseCategory(c.req.query("category"));
  const season = c.req.query("season") ? Number(c.req.query("season")) : undefined;
  const episode = c.req.query("episode") ? Number(c.req.query("episode")) : undefined;
  const sources = await findSourcesForTitle({ title, category, season, episode });
  return c.json({ title, category, season, episode, count: sources.length, sources });
});

/**
 * Returns file listing and live peer stats for a magnet link.
 */
app.get("/api/kimi/stream/info", async (c) => {
  const magnet = c.req.query("magnet");
  if (!magnet) return c.json({ error: "Missing magnet parameter" }, 400);

  try {
    const torrent = await getOrAddTorrent(magnet);
    return c.json({
      name: torrent.name,
      infoHash: torrent.infoHash,
      numPeers: torrent.numPeers,
      progress: Math.round(torrent.progress * 1000) / 10,
      downloadSpeed: torrent.downloadSpeed,
      files: torrent.files.map((f: { name: string; length: number }, index: number) => ({
        index,
        name: f.name,
        length: f.length,
      })),
    });
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

/**
 * Streams a video file from a magnet URI via HTTP Range requests (206 Partial Content).
 */
app.get("/api/kimi/stream", async (c) => {
  const magnet = c.req.query("magnet");
  if (!magnet) return c.json({ error: "Missing magnet parameter" }, 400);

  const fileIdx = c.req.query("file") ? Number(c.req.query("file")) : undefined;
  const isDownload = c.req.query("download") === "1" || c.req.query("download") === "true";

  try {
    const torrent = await getOrAddTorrent(magnet);
    const file = selectVideoFile(torrent, fileIdx);
    if (!file) return c.json({ error: "No playable file found in torrent" }, 404);

    const total = file.length;
    const contentType = getVideoMimeType(file.name);
    const rangeHeader = c.req.header("range");
    const safeFilename = path.basename(file.name).replace(/["\r\n]/g, "_");
    const extraHeaders: Record<string, string> = isDownload
      ? { "Content-Disposition": `attachment; filename="${safeFilename}"` }
      : {};

    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
      const start = match ? parseInt(match[1], 10) : 0;
      const end = match && match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      const chunkSize = end - start + 1;
      const nodeStream = file.createReadStream({ start, end }) as unknown as Readable;

      return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Content-Type": contentType,
          ...extraHeaders,
        },
      });
    }

    const nodeStream = file.createReadStream() as unknown as Readable;
    return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
      status: 200,
      headers: {
        "Content-Length": String(total),
        "Accept-Ranges": "bytes",
        "Content-Type": contentType,
        ...extraHeaders,
      },
    });
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

// Serve built Vite SPA in production (e.g., Hugging Face Spaces / Docker)
const distDir = path.resolve(process.cwd(), "dist");
if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", (c) => c.html(fs.readFileSync(path.join(distDir, "index.html"), "utf-8")));
}

function parseCategory(raw?: string): MediaCategory {
  if (raw === "movie" || raw === "tv" || raw === "anime") return raw;
  return "anime";
}

console.log(`[kimi-server] Listening on http://0.0.0.0:${PORT}`);
serve({ fetch: app.fetch, port: PORT });
