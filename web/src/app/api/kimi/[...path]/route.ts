import { NextRequest, NextResponse } from "next/server";
import { MediaCategory } from "../../../../lib/kimi/types";
import {
  findSourcesForTitleEdge,
  getCategorizedFeedEdge,
  searchOrganizedMediaEdge,
} from "../../../../lib/kimi/feeds";

export const dynamic = "force-dynamic";

function parseCategory(raw: string | null): MediaCategory {
  if (raw === "movie" || raw === "tv" || raw === "anime") return raw;
  return "anime";
}

function checkEdgeAuth(req: NextRequest): NextResponse | null {
  const secret = (process.env.KIMI_API_KEY || process.env.KIMI_API_SECRET || "").trim();
  if (!secret) return null;

  const key =
    req.headers.get("x-kimi-key")?.trim() ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("key")?.trim();

  if (key !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

async function proxyToExternalBackend(req: NextRequest, pathSegments: string[], baseUrl: string) {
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

  const init: RequestInit = { method: req.method, headers, redirect: "follow" };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }
  const upstream = await fetch(targetUrl.toString(), init);
  return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const externalBackend = process.env.BACKEND_URL?.trim();
  if (externalBackend) {
    return proxyToExternalBackend(req, path, externalBackend);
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
    const cat = parseCategory(req.nextUrl.searchParams.get("category"));
    const refresh = req.nextUrl.searchParams.get("refresh") === "true";
    return NextResponse.json(await getCategorizedFeedEdge(cat, refresh));
  }

  if (route === "feeds/trending") {
    const cat = parseCategory(req.nextUrl.searchParams.get("category"));
    const feed = await getCategorizedFeedEdge(cat);
    return NextResponse.json({ category: cat, updatedAt: feed.updatedAt, items: feed.buckets.trending });
  }

  if (route === "feeds/latest") {
    const cat = parseCategory(req.nextUrl.searchParams.get("category"));
    const feed = await getCategorizedFeedEdge(cat);
    return NextResponse.json({ category: cat, updatedAt: feed.updatedAt, items: feed.buckets.latest });
  }

  if (route === "search") {
    const q = req.nextUrl.searchParams.get("q") || "";
    const catParam = req.nextUrl.searchParams.get("category");
    const cat = catParam === "all" || !catParam ? "all" : parseCategory(catParam);
    const items = await searchOrganizedMediaEdge(q, cat);
    return NextResponse.json({ query: q, category: cat, count: items.length, items });
  }

  if (route === "sources") {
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
    const sources = await findSourcesForTitleEdge({ title, category, season, episode, audio });
    return NextResponse.json({ title, category, season, episode, count: sources.length, sources });
  }

  if (route === "apps") {
    return NextResponse.json({ apps: [] });
  }

  return NextResponse.json(
    { error: "Not available in zero-backend edge mode. Use external magnet or set BACKEND_URL." },
    { status: route.startsWith("stream") ? 501 : 404 }
  );
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    return proxyToExternalBackend(req, path, process.env.BACKEND_URL);
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    return proxyToExternalBackend(req, path, process.env.BACKEND_URL);
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (process.env.BACKEND_URL?.trim()) {
    return proxyToExternalBackend(req, path, process.env.BACKEND_URL);
  }
  return NextResponse.json({ error: "Set BACKEND_URL to manage persistent apps." }, { status: 501 });
}
