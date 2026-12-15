import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Hono } from "hono";
import { AuthConfig, kimiAuthMiddleware, normalizeFingerprint } from "../middleware/auth.js";

function makeTestApp(config: AuthConfig) {
  const app = new Hono();
  app.use("/api/kimi/*", kimiAuthMiddleware(() => config));
  app.get("/api/kimi/health", (c) => c.json({ ok: true }));
  app.get("/api/kimi/feeds/trending", (c) => c.json({ items: [] }));
  return app;
}

test("public health endpoint bypasses auth", async () => {
  const app = makeTestApp({
    secrets: ["super-secret"],
    allowedOrigins: ["https://kimi.example.com"],
    allowedApkFingerprints: ["AABBCC"],
    requireClientAttestation: true,
  });

  const res = await app.request("/api/kimi/health");
  assert.equal(res.status, 200);
});

test("rejects missing or wrong secret and accepts valid X-Kimi-Key", async () => {
  const app = makeTestApp({
    secrets: ["super-secret"],
    allowedOrigins: [],
    allowedApkFingerprints: [],
    requireClientAttestation: false,
  });

  const noKey = await app.request("/api/kimi/feeds/trending");
  assert.equal(noKey.status, 401);

  const badKey = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "wrong" },
  });
  assert.equal(badKey.status, 401);

  const goodKey = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "super-secret" },
  });
  assert.equal(goodKey.status, 200);
});

test("verifies HMAC-SHA256 signature and rejects expired timestamps", async () => {
  const secret = "hmac-secret-123";
  const app = makeTestApp({
    secrets: [secret],
    allowedOrigins: [],
    allowedApkFingerprints: [],
    requireClientAttestation: false,
  });

  const ts = Date.now().toString();
  const path = "/api/kimi/feeds/trending";
  const sig = crypto.createHmac("sha256", secret).update(`${ts}:GET:${path}`).digest("hex");

  const validRes = await app.request(path, {
    headers: { "X-Kimi-Timestamp": ts, "X-Kimi-Signature": sig },
  });
  assert.equal(validRes.status, 200);

  const oldTs = (Date.now() - 10 * 60 * 1000).toString();
  const oldSig = crypto.createHmac("sha256", secret).update(`${oldTs}:GET:${path}`).digest("hex");
  const expiredRes = await app.request(path, {
    headers: { "X-Kimi-Timestamp": oldTs, "X-Kimi-Signature": oldSig },
  });
  assert.equal(expiredRes.status, 401);
});

test("enforces Origin and APK SHA-256 fingerprint attestation", async () => {
  const fp = "AA:BB:CC:DD:EE:FF:00:11";
  const app = makeTestApp({
    secrets: ["sec"],
    allowedOrigins: ["https://kimi.pages.dev"],
    allowedApkFingerprints: [normalizeFingerprint(fp)],
    requireClientAttestation: true,
  });

  // No Origin and no APK fingerprint in strict mode -> 403
  const rawCurl = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "sec" },
  });
  assert.equal(rawCurl.status, 403);

  // Disallowed origin -> 403
  const badOrigin = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "sec", Origin: "https://evil.com" },
  });
  assert.equal(badOrigin.status, 403);

  // Allowed origin -> 200
  const goodOrigin = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "sec", Origin: "https://kimi.pages.dev" },
  });
  assert.equal(goodOrigin.status, 200);

  // Valid APK fingerprint (even lowercase without colons) -> 200
  const goodApk = await app.request("/api/kimi/feeds/trending", {
    headers: { "X-Kimi-Key": "sec", "X-APK-Fingerprint": "aabbccddeeff0011" },
  });
  assert.equal(goodApk.status, 200);
});
