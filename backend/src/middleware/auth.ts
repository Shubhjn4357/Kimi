import crypto from "node:crypto";
import type { Context, Next } from "hono";
import { getActiveAppCredentials } from "../services/appsStore.js";

const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000; // 5 minutes

export interface AuthConfig {
  secrets: string[];
  allowedOrigins: string[];
  allowedApkFingerprints: string[];
  requireClientAttestation: boolean;
}

/**
 * Normalizes a SHA-256 APK certificate fingerprint (strips colons/spaces, uppercases).
 */
export function normalizeFingerprint(fp: string): string {
  return fp.replace(/[:\s-]/g, "").toUpperCase();
}

/**
 * Loads authentication and client attestation configuration from environment variables.
 */
export function loadAuthConfig(): AuthConfig {
  const rawSecrets = [process.env.KIMI_API_SECRET || "", process.env.KIMI_API_SECRETS || ""]
    .join(",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const allowedOrigins = (process.env.KIMI_ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);

  const allowedApkFingerprints = (process.env.KIMI_ALLOWED_APK_FINGERPRINTS || "")
    .split(",")
    .map(normalizeFingerprint)
    .filter(Boolean);

  const appCreds = getActiveAppCredentials();

  return {
    secrets: Array.from(new Set([...rawSecrets, ...appCreds.secrets])),
    allowedOrigins: Array.from(new Set([...allowedOrigins, ...appCreds.origins])),
    allowedApkFingerprints: Array.from(new Set([...allowedApkFingerprints, ...appCreds.apkFingerprints])),
    requireClientAttestation: process.env.KIMI_REQUIRE_CLIENT_ATTESTATION === "true",
  };
}

/**
 * Performs constant-time string comparison to prevent timing attacks.
 */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies an HMAC-SHA256 request signature against any configured secret.
 */
export function verifyHmacSignature(
  secrets: string[],
  timestampRaw: string,
  signatureHex: string,
  method: string,
  path: string
): boolean {
  const tsNum = Number(timestampRaw);
  if (!Number.isFinite(tsNum)) return false;

  // Accept both seconds and milliseconds
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  if (Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_DRIFT_MS) {
    return false;
  }

  const payload = `${timestampRaw}:${method.toUpperCase()}:${path}`;
  return secrets.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
    return safeEqual(expected, signatureHex.toLowerCase());
  });
}

/**
 * Hono middleware enforcing secret key / HMAC signature, site Origin, and APK fingerprint checks.
 */
export function kimiAuthMiddleware(getConfig: () => AuthConfig = loadAuthConfig) {
  return async (c: Context, next: Next) => {
    if (c.req.method === "OPTIONS") {
      return next();
    }

    const path = c.req.path;
    if (path === "/api/kimi/health" || path === "/api/kimi/docs") {
      return next();
    }

    const config = getConfig();

    // 1. Secret / HMAC verification (skipped only when no secret is configured in local dev)
    if (config.secrets.length > 0) {
      const sig = c.req.header("x-kimi-signature");
      const ts = c.req.header("x-kimi-timestamp");
      const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "").trim();
      const apiKey = c.req.header("x-kimi-key")?.trim() || bearer || c.req.query("key")?.trim();

      let secretOk = false;
      if (sig && ts) {
        secretOk = verifyHmacSignature(config.secrets, ts, sig, c.req.method, path);
      } else if (apiKey) {
        secretOk = config.secrets.some((s) => safeEqual(s, apiKey));
      }

      if (!secretOk) {
        return c.json(
          {
            error: "Unauthorized",
            message: "Valid X-Kimi-Key, Bearer token, or HMAC X-Kimi-Signature is required.",
          },
          401
        );
      }
    }

    // 2. Client attestation: Origin (Web) or APK SHA-256 Fingerprint (Android)
    const originHeader = c.req.header("origin")?.replace(/\/$/, "");
    const apkFpHeader = c.req.header("x-apk-fingerprint");

    const hasOriginAllowlist = config.allowedOrigins.length > 0;
    const hasApkAllowlist = config.allowedApkFingerprints.length > 0;

    if (hasOriginAllowlist || hasApkAllowlist) {
      const originMatch =
        hasOriginAllowlist && originHeader
          ? config.allowedOrigins.includes("*") || config.allowedOrigins.includes(originHeader)
          : false;

      const apkMatch =
        hasApkAllowlist && apkFpHeader
          ? config.allowedApkFingerprints.includes(normalizeFingerprint(apkFpHeader))
          : false;

      // Browser requests sending Origin must match allowedOrigins
      if (originHeader && hasOriginAllowlist && !originMatch) {
        return c.json({ error: "Forbidden", message: "Origin not in allowlist." }, 403);
      }

      // Android requests sending X-APK-Fingerprint must match allowedApkFingerprints
      if (apkFpHeader && hasApkAllowlist && !apkMatch) {
        return c.json({ error: "Forbidden", message: "APK fingerprint not authorized." }, 403);
      }

      // Strict mode: require at least one valid client attestation (Origin or APK fingerprint)
      if (config.requireClientAttestation && !originMatch && !apkMatch) {
        return c.json(
          {
            error: "Forbidden",
            message: "Client attestation required (allowed Origin or X-APK-Fingerprint).",
          },
          403
        );
      }
    }

    return next();
  };
}
