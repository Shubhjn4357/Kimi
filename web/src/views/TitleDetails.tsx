"use client";

import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Star } from "lucide-react";
import { KimiCategory } from "../api/kimi";
import TorrentSourcesPanel from "../components/ui/TorrentSourcesPanel";
import PlayerDownloadButton from "../components/ui/PlayerDownloadButton";

interface ResolvedMeta {
  title: string;
  poster?: string;
  backdrop?: string;
  score?: string;
  synopsis?: string;
  genres?: string[];
}

export default function TitleDetails() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawTitle = searchParams.get("title") || "Unknown Title";
  const category = (searchParams.get("category") as KimiCategory) || "movie";

  const [meta, setMeta] = useState<ResolvedMeta>({
    title: rawTitle,
    poster: searchParams.get("poster") || undefined,
    score: searchParams.get("score") || undefined,
    synopsis: searchParams.get("synopsis") || undefined,
  });

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        if (category === "anime") {
          const res = await fetch("https://graphql.anilist.co", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: `query ($search: String) {
                Media(search: $search, type: ANIME) {
                  title { english romaji }
                  description(asHtml: false)
                  averageScore
                  genres
                  coverImage { extraLarge large }
                  bannerImage
                }
              }`,
              variables: { search: rawTitle },
            }),
          });
          if (res.ok && active) {
            const json = await res.json();
            const m = json?.data?.Media;
            if (m) {
              setMeta({
                title: m.title?.english || m.title?.romaji || rawTitle,
                poster: m.coverImage?.extraLarge || m.coverImage?.large || meta.poster,
                backdrop: m.bannerImage,
                score: m.averageScore ? (m.averageScore / 10).toFixed(1) : meta.score,
                synopsis: m.description?.replace(/<[^>]+>/g, "").trim(),
                genres: m.genres,
              });
            }
          }
        } else {
          const cmType = category === "tv" ? "series" : "movie";
          const res = await fetch(
            `https://v3-cinemeta.strem.io/catalog/${cmType}/top/search=${encodeURIComponent(rawTitle)}.json`
          );
          if (res.ok && active) {
            const json = await res.json();
            const m = json?.metas?.[0];
            if (m) {
              setMeta({
                title: m.name || rawTitle,
                poster: m.poster || meta.poster,
                backdrop: m.background,
                score: m.imdbRating || meta.score,
                synopsis: m.description,
                genres: m.genres,
              });
            }
          }
        }
      } catch {
        // Non-fatal
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, [rawTitle, category]);

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      {/* Backdrop Header */}
      <div className="relative h-56 sm:h-72 w-full overflow-hidden bg-surface">
        {(meta.backdrop || meta.poster) && (
          <img
            src={meta.backdrop || meta.poster}
            alt={meta.title}
            className="w-full h-full object-cover opacity-35 blur-sm scale-105"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
        <button
          onClick={() => navigate(-1)}
          className="absolute top-4 left-4 p-2.5 rounded-xl bg-black/50 hover:bg-black/70 text-white border border-white/10 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </div>

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-8 -mt-28 relative z-10 space-y-8">
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          {meta.poster && (
            <img
              src={meta.poster}
              alt={meta.title}
              className="w-36 sm:w-44 aspect-[2/3] object-cover rounded-2xl border border-white/10 shadow-2xl shrink-0 bg-card"
            />
          )}
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-lg bg-primary/20 text-primary text-xs font-bold uppercase">
                {category}
              </span>
              {meta.score && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-bold">
                  <Star className="w-3.5 h-3.5 fill-current" /> {meta.score}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-4xl font-display font-extrabold tracking-tight">
              {meta.title}
            </h1>

            {meta.genres && meta.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {meta.genres.map((g) => (
                  <span
                    key={g}
                    className="px-2.5 py-1 rounded-full bg-card border border-border text-xs text-white/80"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            {meta.synopsis && (
              <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">
                {meta.synopsis}
              </p>
            )}

            <div className="pt-1">
              <PlayerDownloadButton title={meta.title} category={category} />
            </div>
          </div>
        </div>

        {/* Merged Sources with Dynamic Options (Stream, Magnet, .torrent, DDL) */}
        <TorrentSourcesPanel title={meta.title} category={category} />
      </div>
    </div>
  );
}
