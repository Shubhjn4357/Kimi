import WebTorrent, { type Torrent, type TorrentFile } from "webtorrent";
import path from "node:path";
import os from "node:os";

const VIDEO_EXTENSIONS = new Set([".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v"]);
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;

interface ActiveTorrentEntry {
  torrent: Torrent;
  lastAccess: number;
}

const client = new WebTorrent();
const activeTorrents = new Map<string, ActiveTorrentEntry>();

// Periodically clean up idle torrents to keep memory and disk usage low
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of activeTorrents.entries()) {
    if (now - entry.lastAccess > IDLE_TIMEOUT_MS) {
      entry.torrent.destroy({ destroyStore: true }, () => {});
      activeTorrents.delete(key);
    }
  }
}, 60 * 1000).unref();

/**
 * Resolves or attaches a magnet URI in WebTorrent and waits until torrent metadata is ready.
 */
export function getOrAddTorrent(magnet: string): Promise<Torrent> {
  const existing = activeTorrents.get(magnet);
  if (existing) {
    existing.lastAccess = Date.now();
    return Promise.resolve(existing.torrent);
  }

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for torrent metadata/peers"));
    }, 25000);

    const tmpDir = path.join(os.tmpdir(), "kimi-streams");
    const torrent = client.add(magnet, { path: tmpDir });

    torrent.once("ready", () => {
      clearTimeout(timeout);
      activeTorrents.set(magnet, { torrent, lastAccess: Date.now() });
      resolve(torrent);
    });

    torrent.once("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

/**
 * Selects the best playable video file from a torrent (or a specific file index).
 */
export function selectVideoFile(torrent: Torrent, fileIndex?: number): TorrentFile | null {
  if (fileIndex !== undefined && torrent.files[fileIndex]) {
    return torrent.files[fileIndex];
  }
  const videoFiles = torrent.files
    .filter((f: TorrentFile) => VIDEO_EXTENSIONS.has(path.extname(f.name).toLowerCase()))
    .sort((a: TorrentFile, b: TorrentFile) => b.length - a.length);

  return videoFiles[0] || torrent.files[0] || null;
}

/**
 * Returns MIME content-type for a video filename.
 */
export function getVideoMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mkv") return "video/x-matroska";
  if (ext === ".mov") return "video/quicktime";
  return "application/octet-stream";
}

/**
 * Returns active WebTorrent session statistics for health monitoring.
 */
export function getStreamStats() {
  return {
    activeTorrents: activeTorrents.size,
    downloadSpeed: client.downloadSpeed,
    uploadSpeed: client.uploadSpeed,
    ratio: client.ratio,
  };
}
