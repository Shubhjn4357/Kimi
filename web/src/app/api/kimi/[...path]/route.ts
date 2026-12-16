import { NextRequest, NextResponse } from "next/server";
import type { MediaCategory } from "../../../../lib/kimi/types";

export const dynamic = "force-dynamic";

function parseCategory(raw: string | null): MediaCategory {
  if (raw === "movie" || raw === "tv" || raw === "anime") return raw;
  return "anime";
}

function checkEdgeAuth(req: NextRequest): NextResponse | null {
  const secret = (process.env.KIMI_API_KEY || process.env.KIMI_API_SECRET || "").trim();
  if (!secret) return null;

  // Allow first-party same-origin requests from the Kimi web app itself
  const secFetchSite = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const expectedOrigin = req.nextUrl.origin;
  if (
    secFetchSite === "same-origin" ||
    origin === expectedOrigin ||
    (referer && referer.startsWith(expectedOrigin))
  ) {
    return null;
  }

  const key =
    req.headers.get("x-kimi-key")?.trim() ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("key")?.trim();

  if (key !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

async function tryProxyToExternalBackend(
  req: NextRequest,
  pathSegments: string[],
  baseUrl: string
): Promise<Response | null> {
  if (!baseUrl || /hf\.space/i.test(baseUrl)) {
    return null;
  }
  try {
    const targetUrl = new URL(`${baseUrl.replace(/\/$/, "")}/api/kimi/${pathSegments.join("/")}`);
    req.nextUrl.searchParams.forEach((value, key) => targetUrl.searchParams.append(key, value));

    const headers = new Headers();
    for (const h of ["content-type", "range", "accept", "x-kimi-key", "x-apk-fingerprint"]) {
      const val = req.headers.get(h);
      if (val) headers.set(h, val);
    }
    if (!headers.has("x-kimi-key") && process.env.KIMI_API_KEY) {
      headers.set("x-kimi-key", process.env.KIMI_API_KEY);
    }

    const init: RequestInit = {
      method: req.method,
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = await req.arrayBuffer();
    }
    const upstream = await fetch(targetUrl.toString(), init);
    if (upstream.status >= 500) return null;
    return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const externalBackend = process.env.BACKEND_URL?.trim();
  if (externalBackend) {
    const proxied = await tryProxyToExternalBackend(req, path, externalBackend);
    if (proxied) return proxied;
  }

  const route = path.join("/");
  if (route === "health") {
    return NextResponse.json({
      app: "kimi",
      status: "ok",
      mode: "cloudflare-edge",
      obscura: { installed: false, binaryPath: "" },
      stream: { activeTorrents: 0, downloadSpeed: 0, uploadSpeed: 0 },
      timestamp: new Date().toISOString(),
    });
  }

  const authErr = checkEdgeAuth(req);
  if (authErr) return authErr;

  try {
    if (route === "events") {
      const payload = JSON.stringify({
        app: "kimi",
        status: "connected",
        uptimeSec: 0,
        obscura: { installed: false, binaryPath: "" },
        stream: { activeTorrents: 0, downloadSpeed: 0, uploadSpeed: 0 },
        registeredApps: 0,
        timestamp: new Date().toISOString(),
      });
      return new Response(`event: heartbeat\ndata: ${payload}\n\n`, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        },
      });
    }

    if (route === "feeds/all") {
      const { getCategorizedFeedEdge } = await import("../../../../lib/kimi/feeds");
      const cat = parseCategory(req.nextUrl.searchParams.get("category"));
      const refresh = req.nextUrl.searchParams.get("refresh") === "true";
      const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || "1"));
      return NextResponse.json(await getCategorizedFeedEdge(cat, refresh, page));
    }

    if (route === "feeds/trending") {
      const { getCategorizedFeedEdge } = await import("../../../../lib/kimi/feeds");
      const cat = parseCategory(req.nextUrl.searchParams.get("category"));
      const feed = await getCategorizedFeedEdge(cat);
      return NextResponse.json({ category: cat, updatedAt: feed.updatedAt, items: feed.buckets.trending });
    }

    if (route === "feeds/latest") {
      const { getCategorizedFeedEdge } = await import("../../../../lib/kimi/feeds");
      const cat = parseCategory(req.nextUrl.searchParams.get("category"));
      const feed = await getCategorizedFeedEdge(cat);
      return NextResponse.json({ category: cat, updatedAt: feed.updatedAt, items: feed.buckets.latest });
    }

    if (route === "search") {
      const { searchOrganizedMediaEdge } = await import("../../../../lib/kimi/feeds");
      const q = req.nextUrl.searchParams.get("q") || "";
      const catParam = req.nextUrl.searchParams.get("category");
      const cat = catParam === "all" || !catParam ? "all" : parseCategory(catParam);
      const items = await searchOrganizedMediaEdge(q, cat);
      return NextResponse.json({ query: q, category: cat, count: items.length, items });
    }

    if (route === "sources") {
      const { findSourcesForTitleEdge } = await import("../../../../lib/kimi/feeds");
      const title = req.nextUrl.searchParams.get("title") || "";
      if (!title.trim()) return NextResponse.json({ error: "Missing title" }, { status: 400 });
      const category = parseCategory(req.nextUrl.searchParams.get("category"));
      const season = req.nextUrl.searchParams.get("season")
        ? Number(req.nextUrl.searchParams.get("season"))
        : undefined;
      const episode = req.nextUrl.searchParams.get("episode")
        ? Number(req.nextUrl.searchParams.get("episode"))
        : undefined;
      const audioParam = req.nextUrl.searchParams.get("audio");
      const audio = audioParam === "sub" || audioParam === "dub" ? audioParam : undefined;
      const forceRefresh = req.nextUrl.searchParams.get("refresh") === "true";
      const verifyLinks = req.nextUrl.searchParams.get("verify") !== "false";
      const sources = await findSourcesForTitleEdge({
        title,
        category,
        season,
        episode,
        audio,
        forceRefresh,
        verifyLinks,
      });
      return NextResponse.json({ title, category, season, episode, count: sources.length, sources });
    }

    if (route === "anikoto/catalog") {
      const { fetchAnikotoCatalog } = await import("../../../../lib/kimi/anikoto");
      const section = req.nextUrl.searchParams.get("section") || "latest-updated";
      const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || "1"));
      const data = await fetchAnikotoCatalog(section, page);
      return NextResponse.json(data);
    }

    if (route === "anikoto/watch") {
      const { resolveAnikotoWatch, searchAnikotoByTitle } = await import("../../../../lib/kimi/anikoto");
      const slug = req.nextUrl.searchParams.get("slug")?.trim();
      const title = req.nextUrl.searchParams.get("title")?.trim();
      const ep = Math.max(1, Number(req.nextUrl.searchParams.get("ep") || "1"));
      if (slug) {
        const data = await resolveAnikotoWatch(slug, ep);
        return NextResponse.json(data);
      }
      if (title) {
        const found = await searchAnikotoByTitle(title);
        if (!found) return NextResponse.json({ error: "Not found on Anikoto" }, { status: 404 });
        const data = await resolveAnikotoWatch(found.slug, ep);
        return NextResponse.json(data);
      }
      return NextResponse.json({ error: "Missing slug or title" }, { status: 400 });
    }

    if (route === "apps") {
      return NextResponse.json({ apps: [] });
    }

    return NextResponse.json(
      { error: "Not available in zero-backend edge mode. Use external magnet or set BACKEND_URL." },
      { status: route.startsWith("stream") ? 501 : 404 }
    );
  } catch (err) {
    console.error(`[api/kimi/${route}] Edge error:`, err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Edge handler failed" },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    const proxied = await tryProxyToExternalBackend(req, path, process.env.BACKEND_URL);
    if (proxied) return proxied;
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    const proxied = await tryProxyToExternalBackend(req, path, process.env.BACKEND_URL);
    if (proxied) return proxied;
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    const proxied = await tryProxyToExternalBackend(req, path, process.env.BACKEND_URL);
    if (proxied) return proxied;
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}
