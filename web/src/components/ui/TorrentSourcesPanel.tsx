"use client";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Download, FileDown, Magnet, Play, RefreshCw, Tv, Users } from "lucide-react";
import { Skeleton } from "./Skeletons";
import {
  AnikotoWatchData,
  fetchAnikotoWatch,
  fetchKimiSources,
  KimiCategory,
  KimiTorrentSource,
} from "../../api/kimi";

interface TorrentSourcesPanelProps {
  title: string;
  category: KimiCategory;
  season?: number;
  episode?: number;
}

export default function TorrentSourcesPanel({
  title,
  category,
  season,
  episode,
}: TorrentSourcesPanelProps) {
  const [sources, setSources] = useState<KimiTorrentSource[]>([]);
  const [anikoto, setAnikoto] = useState<AnikotoWatchData | null>(null);
  const [activeEmbed, setActiveEmbed] = useState<string | null>(null);
  const [activeMp4, setActiveMp4] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSources = async (forceRefresh = false) => {
    setLoading(true);
    const [data, ani] = await Promise.all([
      fetchKimiSources({ title, category, season, episode, refresh: forceRefresh }),
      category === "anime" ? fetchAnikotoWatch({ title, ep: episode || 1 }) : Promise.resolve(null),
    ]);
    setSources(data);
    setAnikoto(ani);
    setLoading(false);
  };

  useEffect(() => {
    if (!title) return;
    let active = true;
    setLoading(true);
    setActiveEmbed(null);
    Promise.all([
      fetchKimiSources({ title, category, season, episode }),
      category === "anime" ? fetchAnikotoWatch({ title, ep: episode || 1 }) : Promise.resolve(null),
    ]).then(([data, ani]) => {
      if (active) {
        setSources(data);
        setAnikoto(ani);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [title, category, season, episode]);

  return (
    <section className="rounded-2xl bg-[#111116] border border-white/10 p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-display font-bold text-white">
            Scraped Sources (nyaa.si &amp; ext.to)
          </h3>
          <p className="text-xs text-muted-foreground">
            Auto-deduplicated &amp; ranked by quality, audio, and seeders
          </p>
        </div>
        <button
          onClick={() => loadSources(true)}
          disabled={loading}
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          title="Refresh scraped sources"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {anikoto && anikoto.servers.some((s) => s.embedUrl) && (
        <div className="p-3 rounded-xl bg-white/[0.03] border border-primary/20 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Tv className="w-3.5 h-3.5 text-primary" />
              <span>Anikoto Stream Servers (Ep {anikoto.activeEpisode})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {anikoto.servers
                .filter((s) => s.embedUrl)
                .map((srv) => (
                  <button
                    key={srv.linkId}
                    onClick={() => setActiveEmbed(srv.embedUrl!)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                      activeEmbed === srv.embedUrl
                        ? "bg-primary text-white"
                        : "bg-white/10 text-white/80 hover:bg-white/20"
                    }`}
                  >
                    {srv.audio} • {srv.name}
                  </button>
                ))}
            </div>
          </div>
          {activeEmbed && (
            <div className="aspect-video w-full rounded-xl overflow-hidden border border-white/10 bg-black">
              <iframe
                src={activeEmbed}
                className="w-full h-full"
                allowFullScreen
                allow="autoplay; fullscreen"
                title={`${title} Anikoto Player`}
              />
            </div>
          )}
        </div>
      )}

      {activeMp4 && (
        <div className="aspect-video w-full rounded-xl overflow-hidden border border-primary/30 bg-black">
          <video src={activeMp4} controls autoPlay className="w-full h-full" />
        </div>
      )}

      {loading ? (
        <div className="space-y-2 py-2">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="space-y-2 flex-1">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-7 w-20 rounded-lg" />
            </div>
          ))}
        </div>
      ) : sources.length === 0 ? (
        <p className="text-xs text-muted-foreground py-4 text-center">
          No indexed torrent sources found for this title yet.
        </p>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {sources.slice(0, 12).map((src) => (
            <div
              key={src.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/5 hover:border-primary/30 transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium text-white truncate" title={src.rawTitle}>
                  {src.rawTitle}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-semibold uppercase">
                    {src.site}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-white/80">
                    {src.parsed.resolution}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-white/5 text-white/70 uppercase">
                    {src.parsed.audioType}
                  </span>
                  {src.parsed.isBatch && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                      Season Pack
                    </span>
                  )}
                  <span>{src.size}</span>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                    <Users className="w-3 h-3" /> {src.seeders}
                  </span>
                </div>
              </div>

              {(src.magnet || src.downloadUrl || src.torrentUrl) && (
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {src.downloadUrl && /\.mp4(\?|$)/i.test(src.downloadUrl) && (
                    <button
                      type="button"
                      onClick={() => setActiveMp4(src.downloadUrl!)}
                      className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Play MP4
                    </button>
                  )}
                  {src.magnet && (
                    <Link
                      to={`/watch/torrent?title=${encodeURIComponent(title)}&magnet=${encodeURIComponent(src.magnet)}`}
                      className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Stream
                    </Link>
                  )}
                  {src.downloadUrl && (
                    <a
                      href={src.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                      title="Direct Download"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">DDL</span>
                    </a>
                  )}
                  {src.torrentUrl && (
                    <a
                      href={src.torrentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                      title="Download .torrent file"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">.torrent</span>
                    </a>
                  )}
                  {src.downloadUrl && /\.mp4(\?|$)/i.test(src.downloadUrl) && (
                    <button
                      type="button"
                      onClick={() => setActiveMp4(src.downloadUrl!)}
                      className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Play MP4
                    </button>
                  )}
                  {src.magnet && (
                    <a
                      href={src.magnet}
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white/80 hover:text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                      title="Open magnet URI"
                    >
                      <Magnet className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Magnet</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
