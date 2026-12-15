"use client";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Download, ExternalLink, Loader2, Magnet, Server, Wifi } from "lucide-react";
import { buildKimiUrl, getKimiDownloadUrl, getKimiStreamUrl, kimiHeaders } from "../api/kimi";

interface StreamInfo {
  name: string;
  numPeers: number;
  progress: number;
  downloadSpeed: number;
  files: Array<{ index: number; name: string; length: number }>;
}

export default function TorrentPlayer() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const magnet = searchParams.get("magnet") || "";
  const title = searchParams.get("title") || "kimi Stream";
  const [fileIdx, setFileIdx] = useState<number | undefined>(undefined);
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!magnet) {
      setError("No magnet URI provided.");
      setLoadingInfo(false);
      return;
    }

    let active = true;
    async function loadInfo() {
      try {
        const res = await fetch(
          buildKimiUrl(`/api/kimi/stream/info?magnet=${encodeURIComponent(magnet)}`),
          { headers: kimiHeaders() }
        );
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || "Failed to connect to peers");
        }
        const data = (await res.json()) as StreamInfo;
        if (active) {
          setInfo(data);
          setLoadingInfo(false);
        }
      } catch (err) {
        if (active) {
          setError((err as Error).message);
          setLoadingInfo(false);
        }
      }
    }

    loadInfo();
    const poll = setInterval(loadInfo, 5000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [magnet]);

  const streamUrl = magnet ? getKimiStreamUrl(magnet, fileIdx) : "";

  return (
    <div className="min-h-screen bg-[#070709] text-white flex flex-col">
      {/* Top Bar */}
      <header className="h-16 px-4 sm:px-8 border-b border-white/10 flex items-center justify-between gap-4 bg-[#09090b]/90 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base sm:text-lg truncate">{title}</h1>
            <p className="text-xs text-muted-foreground flex items-center gap-2">
              <Server className="w-3.5 h-3.5 text-primary" />
              <span>kimi Internal P2P Stream</span>
              {info && (
                <span className="text-emerald-400 flex items-center gap-1">
                  <Wifi className="w-3 h-3" /> {info.numPeers} peers ({info.progress}%)
                </span>
              )}
            </p>
          </div>
        </div>

        {magnet && (
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={getKimiDownloadUrl(magnet, fileIdx)}
              download
              className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2 transition-colors"
              title="Download video directly from kimi stream"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Download</span>
            </a>
            <a
              href={magnet}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-2 transition-colors"
              title="Open magnet in external player (VLC / qBittorrent)"
            >
              <Magnet className="w-4 h-4 text-primary" />
              <span className="hidden sm:inline">External Magnet</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>
          </div>
        )}
      </header>

      {/* Main Video Container */}
      <main className="flex-1 flex flex-col lg:flex-row gap-6 p-4 sm:p-8 max-w-7xl w-full mx-auto">
        <div className="flex-1 flex flex-col gap-4">
          <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl flex items-center justify-center">
            {error ? (
              <div className="p-6 text-center max-w-md space-y-3">
                <p className="text-sm text-rose-400 font-semibold">{error}</p>
                {magnet && (
                  <a
                    href={magnet}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
                  >
                    <Magnet className="w-4 h-4" /> Open in External App
                  </a>
                )}
              </div>
            ) : loadingInfo ? (
              <div className="flex flex-col items-center gap-3 text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
                <p className="text-sm">Connecting to torrent peers via kimi...</p>
              </div>
            ) : (
              <video
                key={streamUrl}
                src={streamUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            )}
          </div>
        </div>

        {/* File Selector Sidebar (for multi-episode season packs / batches) */}
        {info && info.files.length > 1 && (
          <aside className="w-full lg:w-80 bg-[#111115] border border-white/10 rounded-2xl p-4 flex flex-col gap-2 max-h-[540px] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-white/5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Season Pack ({info.files.length} files)
              </h2>
              <button
                onClick={() => {
                  info.files.forEach((f, idx) => {
                    setTimeout(() => {
                      const a = document.createElement("a");
                      a.href = getKimiDownloadUrl(magnet, f.index);
                      a.download = f.name;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                    }, idx * 600);
                  });
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                title="Bulk download all episodes in this season pack"
              >
                <Download className="w-3 h-3" /> Bulk DL All
              </button>
            </div>
            {info.files.map((f) => (
              <div
                key={f.index}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs transition-colors ${
                  fileIdx === f.index
                    ? "bg-primary/20 text-primary border border-primary/40 font-semibold"
                    : "bg-white/5 hover:bg-white/10 text-white/80"
                }`}
              >
                <button
                  onClick={() => setFileIdx(f.index)}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="truncate">{f.name}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {(f.length / (1024 * 1024)).toFixed(1)} MB
                  </div>
                </button>
                <a
                  href={getKimiDownloadUrl(magnet, f.index)}
                  download={f.name}
                  className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 shrink-0"
                  title={`Download ${f.name}`}
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </aside>
        )}
      </main>
    </div>
  );
}
