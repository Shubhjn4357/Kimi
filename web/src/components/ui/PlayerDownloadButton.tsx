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
 * Resolves the highest-ranked scraped torrent source for the playing title and starts a direct download.
 */
export default function PlayerDownloadButton({
  title,
  category,
  season,
  episode,
}: PlayerDownloadButtonProps) {
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const handleDownload = async () => {
    if (!title || loading) return;
    setLoading(true);
    setNotFound(false);
    try {
      const sources = await fetchKimiSources({ title, category, season, episode });
      const best = sources.find((s) => Boolean(s.magnet));
      if (!best?.magnet) {
        setNotFound(true);
        setTimeout(() => setNotFound(false), 3000);
        return;
      }
      const a = document.createElement("a");
      a.href = getKimiDownloadUrl(best.magnet);
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleDownload}
      disabled={loading}
      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
      title="Download video from scraped torrent stream"
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
      <span>{notFound ? "No Torrent Found" : loading ? "Finding..." : "Download"}</span>
    </button>
  );
}
