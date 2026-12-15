"use client";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { buildKimiUrl, getBackendBaseUrl, getKimiApiKey, kimiHeaders } from "../api/kimi";

export type ConnectionStatus = "connected" | "connecting" | "offline";

export interface BackendHeartbeat {
  app: string;
  status: string;
  uptimeSec: number;
  obscura: { installed: boolean; binaryPath: string };
  stream: { activeTorrents: number; downloadSpeed: number; uploadSpeed: number };
  registeredApps: number;
  timestamp: string;
}

interface BackendContextValue {
  status: ConnectionStatus;
  backendUrl: string;
  apiKey: string;
  heartbeat: BackendHeartbeat | null;
  lastError: string | null;
  setConnectionConfig: (url: string, key: string) => void;
  reconnect: () => void;
}

const BackendContext = createContext<BackendContextValue | undefined>(undefined);

export function BackendProvider({ children }: { children: React.ReactNode }) {
  const [backendUrl, setBackendUrl] = useState<string>(() => getBackendBaseUrl());
  const [apiKey, setApiKey] = useState<string>(() => getKimiApiKey());
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [heartbeat, setHeartbeat] = useState<BackendHeartbeat | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const esRef = useRef<EventSource | null>(null);

  const reconnect = useCallback(() => setNonce((n) => n + 1), []);

  const setConnectionConfig = useCallback((url: string, key: string) => {
    const cleanUrl = url.trim().replace(/\/$/, "");
    const cleanKey = key.trim();
    localStorage.setItem("kimi_backend_url", cleanUrl);
    localStorage.setItem("kimi_api_key", cleanKey);
    setBackendUrl(cleanUrl);
    setApiKey(cleanKey);
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }

    setStatus("connecting");
    setLastError(null);

    const checkHealth = async () => {
      try {
        const res = await fetch(buildKimiUrl("/api/kimi/health"), { headers: kimiHeaders() });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as BackendHeartbeat;
        if (!active) return;
        setHeartbeat((prev) => ({
          ...prev,
          ...data,
          uptimeSec: data.uptimeSec ?? prev?.uptimeSec ?? 0,
          registeredApps: data.registeredApps ?? prev?.registeredApps ?? 0,
        }));
        setStatus("connected");
        setLastError(null);
      } catch (err) {
        if (!active) return;
        setStatus("offline");
        setLastError((err as Error).message);
      }
    };

    // Use SSE for always-on push heartbeat (pass key as query param if configured)
    const keyQs = apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
    const eventsUrl = buildKimiUrl(`/api/kimi/events${keyQs}`);

    try {
      const es = new EventSource(eventsUrl);
      esRef.current = es;

      es.addEventListener("heartbeat", (evt) => {
        if (!active) return;
        try {
          const data = JSON.parse((evt as MessageEvent).data) as BackendHeartbeat;
          setHeartbeat(data);
          setStatus("connected");
          setLastError(null);
        } catch {
          // Ignore malformed event
        }
      });

      es.onerror = () => {
        if (!active) return;
        es.close();
        esRef.current = null;
        checkHealth();
        reconnectTimer = setTimeout(() => {
          if (active) setNonce((n) => n + 1);
        }, 8000);
      };
    } catch {
      checkHealth();
    }

    // Backup keep-alive ping every 30s to keep Hugging Face Spaces awake
    pollTimer = setInterval(checkHealth, 30000);

    return () => {
      active = false;
      if (esRef.current) esRef.current.close();
      if (pollTimer) clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [backendUrl, apiKey, nonce]);

  return (
    <BackendContext.Provider
      value={{ status, backendUrl, apiKey, heartbeat, lastError, setConnectionConfig, reconnect }}
    >
      {children}
    </BackendContext.Provider>
  );
}

export function useBackend() {
  const ctx = useContext(BackendContext);
  if (!ctx) throw new Error("useBackend must be used inside BackendProvider");
  return ctx;
}
