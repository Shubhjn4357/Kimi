import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

async function proxyToBackend(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const baseUrl = (
    process.env.BACKEND_URL ||
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    "http://127.0.0.1:4000"
  ).replace(/\/$/, "");

  const targetUrl = new URL(`${baseUrl}/api/kimi/${path.join("/")}`);
  req.nextUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.append(key, value);
  });

  const headers = new Headers();
  const forwardHeaders = ["content-type", "range", "accept", "x-kimi-key", "x-apk-fingerprint"];
  for (const h of forwardHeaders) {
    const val = req.headers.get(h);
    if (val) headers.set(h, val);
  }

  // Inject Cloudflare Runtime Secret server-side so it doesn't have to live in client JS
  if (!headers.has("x-kimi-key") && process.env.KIMI_API_KEY) {
    headers.set("x-kimi-key", process.env.KIMI_API_KEY);
  }

  const init: RequestInit = {
    method: req.method,
    headers,
    redirect: "follow",
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }

  const upstream = await fetch(targetUrl.toString(), init);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: upstream.headers,
  });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(req, ctx);
}
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(req, ctx);
}
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(req, ctx);
}
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(req, ctx);
}
