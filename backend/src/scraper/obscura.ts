import { ObscuraFetch, getBinaryPath, obscuraScrape } from "obscura-node";
import fs from "node:fs";

export interface ObscuraFetchResult {
  html: string;
  engine: "obscura" | "fetch";
}

/**
 * Checks whether the Obscura binary is installed and ready on disk.
 */
export async function getObscuraStatus(): Promise<{ installed: boolean; binaryPath: string }> {
  try {
    const binaryPath = await getBinaryPath();
    return {
      installed: Boolean(binaryPath && fs.existsSync(binaryPath)),
      binaryPath: binaryPath || "",
    };
  } catch {
    return { installed: false, binaryPath: "" };
  }
}

/**
 * Fetches a target URL using Obscura headless engine (with stealth mode) and falls back
 * to standard HTTP fetch if Obscura fails or times out.
 */
export async function fetchHtmlWithObscura(
  url: string,
  options: { timeoutMs?: number; stealth?: boolean; preferDirect?: boolean } = {}
): Promise<ObscuraFetchResult> {
  const timeoutMs = options.timeoutMs ?? 18000;

  if (options.preferDirect) {
    try {
      const direct = await directFetch(url, timeoutMs);
      if (direct && direct.length > 200) {
        return { html: direct, engine: "fetch" };
      }
    } catch {
      // Fall through to Obscura
    }
  }

  try {
    const html = await ObscuraFetch(url, {
      dump: "html",
      stealth: options.stealth ?? true,
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
      quiet: true,
    });
    if (typeof html === "string" && html.length > 100) {
      return { html, engine: "obscura" };
    }
  } catch (err) {
    console.warn(`[ObscuraFetch] Failed for ${url}, falling back to fetch:`, (err as Error).message);
  }

  const fallbackHtml = await directFetch(url, timeoutMs);
  return { html: fallbackHtml, engine: "fetch" };
}

/**
 * Scrapes multiple URLs concurrently using Obscura worker processes.
 */
export async function scrapeBatchWithObscura(urls: string[], concurrency = 4): Promise<string[]> {
  if (urls.length === 0) return [];
  try {
    const results = await obscuraScrape(urls, {
      stealth: true,
      concurrency,
    });
    return results.map((r: unknown) => (typeof r === "string" ? r : ""));
  } catch (err) {
    console.warn("[obscuraScrape] Batch failed, falling back to sequential fetch:", (err as Error).message);
    return Promise.all(
      urls.map(async (u) => {
        try {
          return await directFetch(u, 12000);
        } catch {
          return "";
        }
      })
    );
  }
}

async function directFetch(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
