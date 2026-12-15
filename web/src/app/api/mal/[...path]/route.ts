import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const target = new URL(`https://api.myanimelist.net/v2/${path.join("/")}`);
  req.nextUrl.searchParams.forEach((v, k) => target.searchParams.append(k, v));

  const upstream = await fetch(target.toString(), {
    headers: {
      "X-MAL-CLIENT-ID": process.env.MAL_CLIENT_ID || "6114d00ca681b7701d1e15fe11a4987e",
      "User-Agent": "Mozilla/5.0",
    },
  });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") || "application/json" },
  });
}
