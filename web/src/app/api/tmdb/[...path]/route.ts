import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const target = new URL(`https://api.themoviedb.org/3/${path.join("/")}`);
  req.nextUrl.searchParams.forEach((v, k) => target.searchParams.append(k, v));
  if (!target.searchParams.has("api_key")) {
    target.searchParams.set("api_key", process.env.TMDB_API_KEY || "4e44d9029b1270a757cddc766a1bcb63");
  }

  const upstream = await fetch(target.toString());
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") || "application/json" },
  });
}
