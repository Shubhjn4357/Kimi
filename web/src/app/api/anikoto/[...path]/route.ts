import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const target = new URL(`https://anikotoapi.site/${path.join("/")}`);
  req.nextUrl.searchParams.forEach((v, k) => target.searchParams.append(k, v));

  const upstream = await fetch(target.toString());
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") || "application/json" },
  });
}
