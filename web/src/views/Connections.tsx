"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Copy,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { useBackend } from "../context/BackendContext";
import {
  AppClientType,
  deleteExternalApp,
  fetchRegisteredApps,
  registerExternalApp,
  RegisteredApp,
  toggleExternalApp,
} from "../api/kimi";

export default function Connections() {
  const { status, backendUrl, apiKey, heartbeat, lastError, setConnectionConfig, reconnect } = useBackend();

  const [urlInput, setUrlInput] = useState(backendUrl);
  const [keyInput, setKeyInput] = useState(apiKey);
  const [savedNotice, setSavedNotice] = useState(false);

  const [apps, setApps] = useState<RegisteredApp[]>([]);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [loadingApps, setLoadingApps] = useState(false);

  // New app form state
  const [appName, setAppName] = useState("");
  const [appType, setAppType] = useState<AppClientType>("android");
  const [appOrigin, setAppOrigin] = useState("");
  const [appFingerprint, setAppFingerprint] = useState("");
  const [appPackage, setAppPackage] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadApps = async () => {
    setLoadingApps(true);
    setAppsError(null);
    try {
      const list = await fetchRegisteredApps();
      setApps(list);
    } catch (err) {
      setAppsError((err as Error).message);
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    if (status === "connected") loadApps();
  }, [status]);

  const handleSaveBackend = (e: React.FormEvent) => {
    e.preventDefault();
    setConnectionConfig(urlInput, keyInput);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleCreateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appName.trim()) return;
    try {
      const created = await registerExternalApp({
        name: appName,
        type: appType,
        origin: appType === "web" ? appOrigin : undefined,
        apkFingerprint: appType === "android" ? appFingerprint : undefined,
        packageName: appType === "android" ? appPackage : undefined,
      });
      setApps((prev) => [created, ...prev]);
      setAppName("");
      setAppOrigin("");
      setAppFingerprint("");
      setAppPackage("");
    } catch (err) {
      setAppsError((err as Error).message);
    }
  };

  const copyConfig = (app: RegisteredApp) => {
    const base = backendUrl || window.location.origin;
    const config = {
      baseUrl: `${base}/api/kimi`,
      secret: app.secret,
      headers: {
        "X-Kimi-Key": app.secret,
        ...(app.apkFingerprint ? { "X-APK-Fingerprint": app.apkFingerprint } : {}),
      },
    };
    navigator.clipboard.writeText(JSON.stringify(config, null, 2));
    setCopiedId(app.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const statusColor =
    status === "connected"
      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
      : status === "connecting"
      ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
      : "bg-rose-500/15 text-rose-400 border-rose-500/30";

  return (
    <div className="min-h-screen bg-[#09090b] text-white p-4 sm:p-8 max-w-6xl mx-auto space-y-8 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-extrabold tracking-tight flex items-center gap-3">
            <Server className="w-7 h-7 text-primary" />
            <span>Backend &amp; App Connections</span>
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Maintain an always-on link to your Hugging Face backend and authorize external APKs, websites, or AI agents.
          </p>
        </div>

        <div className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 w-fit ${statusColor}`}>
          <Activity className="w-4 h-4" />
          <span className="uppercase">{status}</span>
          <button onClick={reconnect} className="ml-1 hover:opacity-75 cursor-pointer" title="Reconnect">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Backend Status + URL Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveBackend}
          className="rounded-2xl bg-[#111116] border border-white/10 p-5 space-y-4"
        >
          <h2 className="text-base font-display font-bold flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            <span>Always-On Backend Target</span>
          </h2>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Backend URL (leave empty for local Vite proxy, or enter HF Space URL)
            </label>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://your-username-kimi.hf.space"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Access Secret (X-Kimi-Key)
            </label>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Optional secret key"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              Save &amp; Connect
            </button>
            {savedNotice && <span className="text-xs text-emerald-400 font-semibold">Saved &amp; reconnecting!</span>}
            {lastError && <span className="text-xs text-rose-400">{lastError}</span>}
          </div>
        </form>

        {/* Live Telemetry */}
        <div className="rounded-2xl bg-[#111116] border border-white/10 p-5 space-y-4">
          <h2 className="text-base font-display font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <span>Live Backend Telemetry</span>
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="text-muted-foreground">Obscura Engine</div>
              <div className="font-bold text-sm mt-1">
                {heartbeat?.obscura.installed ? "Ready (Binary)" : "HTTP Fallback"}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="text-muted-foreground">Active Torrents</div>
              <div className="font-bold text-sm mt-1">{heartbeat?.stream.activeTorrents ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="text-muted-foreground">Backend Uptime</div>
              <div className="font-bold text-sm mt-1">{heartbeat?.uptimeSec ?? 0}s</div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="text-muted-foreground">Connected Apps</div>
              <div className="font-bold text-sm mt-1">{apps.length}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Register External App */}
      <form
        onSubmit={handleCreateApp}
        className="rounded-2xl bg-[#111116] border border-white/10 p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold flex items-center gap-2">
          <Plus className="w-4 h-4 text-primary" />
          <span>Authorize New App Connection</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            placeholder="App Name (e.g. Kimi Android)"
            className="px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
          />

          <select
            value={appType}
            onChange={(e) => setAppType(e.target.value as AppClientType)}
            className="px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
          >
            <option value="android">Android APK (Fingerprint)</option>
            <option value="web">Website (Origin URL)</option>
            <option value="agent">AI Agent / CLI</option>
          </select>

          {appType === "android" && (
            <input
              type="text"
              value={appFingerprint}
              onChange={(e) => setAppFingerprint(e.target.value)}
              placeholder="SHA-256 APK Fingerprint (AA:BB:...)"
              className="px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
            />
          )}

          {appType === "web" && (
            <input
              type="url"
              value={appOrigin}
              onChange={(e) => setAppOrigin(e.target.value)}
              placeholder="Site Origin (https://mysite.pages.dev)"
              className="px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-primary"
            />
          )}
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Generate App Secret &amp; Authorize
        </button>
      </form>

      {/* Registered Apps List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-display font-bold">Authorized Apps ({apps.length})</h2>
          {appsError && <span className="text-xs text-rose-400">{appsError}</span>}
        </div>

        {loadingApps ? (
          <p className="text-xs text-muted-foreground">Loading registered apps...</p>
        ) : apps.length === 0 ? (
          <p className="text-xs text-muted-foreground p-6 rounded-2xl bg-[#111116] border border-white/10 text-center">
            No external apps registered yet. Add one above to generate its secret key and connection config.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {apps.map((app) => {
              const Icon = app.type === "android" ? Smartphone : app.type === "web" ? Globe : Bot;
              return (
                <div
                  key={app.id}
                  className="p-4 rounded-2xl bg-[#111116] border border-white/10 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded-xl bg-primary/15 text-primary">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm truncate">{app.name}</div>
                        <div className="text-[11px] text-muted-foreground uppercase">{app.type}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          toggleExternalApp(app.id, !app.enabled).then((u) =>
                            setApps((prev) => prev.map((x) => (x.id === u.id ? u : x)))
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          app.enabled
                            ? "bg-emerald-500/20 text-emerald-400"
                            : "bg-white/10 text-muted-foreground"
                        }`}
                      >
                        {app.enabled ? "Active" : "Paused"}
                      </button>
                      <button
                        onClick={() =>
                          deleteExternalApp(app.id).then(() =>
                            setApps((prev) => prev.filter((x) => x.id !== app.id))
                          )
                        }
                        className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                        title="Revoke"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="text-xs font-mono bg-black/50 p-2.5 rounded-xl border border-white/5 truncate">
                    Secret: {app.secret}
                  </div>
                  {app.apkFingerprint && (
                    <div className="text-[11px] font-mono text-muted-foreground truncate">
                      APK FP: {app.apkFingerprint}
                    </div>
                  )}
                  {app.origin && (
                    <div className="text-[11px] font-mono text-muted-foreground truncate">
                      Origin: {app.origin}
                    </div>
                  )}

                  <button
                    onClick={() => copyConfig(app)}
                    className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    {copiedId === app.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied Connection JSON
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy App Connection Config
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
