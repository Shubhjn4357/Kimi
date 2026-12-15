import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type AppClientType = "android" | "web" | "agent";

export interface RegisteredApp {
  id: string;
  name: string;
  type: AppClientType;
  secret: string;
  origin?: string;
  apkFingerprint?: string;
  packageName?: string;
  enabled: boolean;
  createdAt: string;
}

const DATA_DIR =
  process.env.KIMI_DATA_DIR ||
  (fs.existsSync("/data") ? "/data" : path.resolve(process.cwd(), "data"));
const STORE_FILE = path.join(DATA_DIR, "apps.json");

function normalizeFp(fp?: string): string | undefined {
  if (!fp) return undefined;
  const cleaned = fp.replace(/[:\s-]/g, "").toUpperCase();
  return cleaned || undefined;
}

function readStore(): RegisteredApp[] {
  try {
    if (!fs.existsSync(STORE_FILE)) return [];
    const raw = fs.readFileSync(STORE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStore(apps: RegisteredApp[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_FILE, JSON.stringify(apps, null, 2), "utf-8");
}

/**
 * Lists all registered external apps from the persistent store.
 */
export function listRegisteredApps(): RegisteredApp[] {
  return readStore();
}

/**
 * Registers a new external app (Android APK, Web Site, or AI Agent) and generates a secret key.
 */
export function createRegisteredApp(input: {
  name: string;
  type: AppClientType;
  origin?: string;
  apkFingerprint?: string;
  packageName?: string;
  customSecret?: string;
}): RegisteredApp {
  const apps = readStore();
  const secret =
    input.customSecret?.trim() || `kimi_${crypto.randomBytes(24).toString("hex")}`;

  const app: RegisteredApp = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    type: input.type,
    secret,
    origin: input.origin?.trim().replace(/\/$/, "") || undefined,
    apkFingerprint: normalizeFp(input.apkFingerprint),
    packageName: input.packageName?.trim() || undefined,
    enabled: true,
    createdAt: new Date().toISOString(),
  };

  apps.unshift(app);
  writeStore(apps);
  return app;
}

/**
 * Toggles an app's enabled state.
 */
export function setRegisteredAppEnabled(id: string, enabled: boolean): RegisteredApp | null {
  const apps = readStore();
  const target = apps.find((a) => a.id === id);
  if (!target) return null;
  target.enabled = enabled;
  writeStore(apps);
  return target;
}

/**
 * Revokes and deletes a registered app by ID.
 */
export function deleteRegisteredApp(id: string): boolean {
  const apps = readStore();
  const next = apps.filter((a) => a.id !== id);
  if (next.length === apps.length) return false;
  writeStore(next);
  return true;
}

/**
 * Returns active secrets, origins, and APK fingerprints from all enabled registered apps.
 */
export function getActiveAppCredentials(): {
  secrets: string[];
  origins: string[];
  apkFingerprints: string[];
} {
  const enabled = readStore().filter((a) => a.enabled);
  return {
    secrets: enabled.map((a) => a.secret).filter(Boolean),
    origins: enabled.map((a) => a.origin).filter((v): v is string => Boolean(v)),
    apkFingerprints: enabled.map((a) => a.apkFingerprint).filter((v): v is string => Boolean(v)),
  };
}
