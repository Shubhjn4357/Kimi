"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { fetchKimiSources, getKimiDownloadUrl, KimiCategory } from "../../api/kimi";

interface PlayerDownloadButtonProps {
  title: string;
  category: KimiCategory;
  season?: number;
  episode?: number;
}

/**
 * Provides DL [Kiwi Sub] [Kiwi Dub] for Anime, or single Download for Movies/TV.
 */
export default function PlayerDownloadButton({
  title,
  category,
  season,
  episode,
}: PlayerDownloadButtonProps) {
  const [loadingMode, setLoadingMode] = useState<"sub" | "dub" | "default" | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const triggerDownload = async (audio?: "sub" | "dub") => {
    if (!title || loadingMode) return;
    setLoadingMode(audio || "default");
    setStatusMsg(null);
    try {
      const sources = await fetchKimiSources({ title, category, season, episode, audio });
      const ddl = sources.find((s) => Boolean(s.downloadUrl));
      const mag = sources.find((s) => Boolean(s.magnet));

      if (ddl?.downloadUrl) {
        window.open(ddl.downloadUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (mag?.magnet) {
        const a = document.createElement("a");
        a.href = getKimiDownloadUrl(mag.magnet);
        a.download = "";
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      setStatusMsg("No source");
      setTimeout(() => setStatusMsg(null), 2500);
    } finally {
      setLoadingMode(null);
    }
  };

  if (category === "anime") {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-2 py-1">
        <span className="text-[11px] font-extrabold text-emerald-400 inline-flex items-center gap-1">
          <Download className="w-3 h-3" /> DL
        </span>
        <button
          onClick={() => triggerDownload("sub")}
          disabled={loadingMode !== null}
          className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
          title="Download Subbed (Kiwi Sub)"
        >
          {loadingMode === "sub" ? <Loader2 className="w-3 h-3 animate-spin" /> : "Kiwi Sub"}
        </button>
        <button
          onClick={() => triggerDownload("dub")}
          disabled={loadingMode !== null}
          className="px-2 py-1 rounded-lg bg-primary/25 hover:bg-primary/40 text-primary-foreground text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
          title="Download Dubbed (Kiwi Dub)"
        >
          {loadingMode === "dub" ? <Loader2 className="w-3 h-3 animate-spin" /> : "Kiwi Dub"}
        </button>
        {statusMsg && <span className="text-[10px] text-rose-400 font-semibold">{statusMsg}</span>}
      </div>
    );
  }

  return (
    <button
      onClick={() => triggerDownload()}
      disabled={loadingMode !== null}
      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
      title="Download video"
    >
      {loadingMode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
      <span>{statusMsg || (loadingMode ? "Finding..." : "DL")}</span>
    </button>
  );
}
