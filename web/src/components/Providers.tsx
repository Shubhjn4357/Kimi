"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BackendProvider } from "../context/BackendContext";
import { MediaTypeProvider } from "../context/MediaTypeContext";
import { WatchlistProvider } from "../context/WatchlistContext";
import { ContinueWatchingProvider } from "../context/ContinueWatchingContext";
import { ErrorBoundary } from "./ErrorBoundary";
import SplashScreen from "./ui/SplashScreen";

export default function Providers({ children }: { children: React.ReactNode }) {
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 1400);
    return () => clearTimeout(timer);
  }, []);

  return (
    <ErrorBoundary>
      <BackendProvider>
        <MediaTypeProvider>
          <WatchlistProvider>
            <ContinueWatchingProvider>
              <AnimatePresence mode="wait">
                {showSplash && (
                  <motion.div
                    key="splash"
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.35, ease: "easeInOut" }}
                    className="relative z-[9999]"
                  >
                    <SplashScreen />
                  </motion.div>
                )}
              </AnimatePresence>
              {children}
            </ContinueWatchingProvider>
          </WatchlistProvider>
        </MediaTypeProvider>
      </BackendProvider>
    </ErrorBoundary>
  );
}
