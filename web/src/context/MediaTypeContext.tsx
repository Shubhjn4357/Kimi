"use client";
import React, { createContext, useContext, useState, useEffect } from "react";

export type MediaType = "anime" | "movie" | "tv";

interface MediaTypeContextType {
  activeMediaType: MediaType;
  setActiveMediaType: (type: MediaType) => void;
  hasChosenCategory: boolean;
  setHasChosenCategory: (chosen: boolean) => void;
  isReady: boolean;
}

const MediaTypeContext = createContext<MediaTypeContextType | undefined>(undefined);

export function MediaTypeProvider({ children }: { children: React.ReactNode }) {
  const [activeMediaType, setActiveMediaTypeState] = useState<MediaType>("anime");
  const [hasChosenCategory, setHasChosenCategoryState] = useState<boolean>(false);
  const [isReady, setIsReady] = useState<boolean>(false);

  useEffect(() => {
    try {
      const savedType = localStorage.getItem("kimi_media_type");
      if (savedType === "anime" || savedType === "movie" || savedType === "tv") {
        setActiveMediaTypeState(savedType);
      }
      const savedChosen = localStorage.getItem("kimi_category_chosen");
      if (savedChosen === "true" || savedType === "anime" || savedType === "movie" || savedType === "tv") {
        setHasChosenCategoryState(true);
      }
    } catch {
      // Ignore storage errors
    } finally {
      setIsReady(true);
    }
  }, []);

  const setActiveMediaType = (type: MediaType) => {
    setActiveMediaTypeState(type);
    setHasChosenCategoryState(true);
    try {
      localStorage.setItem("kimi_media_type", type);
      localStorage.setItem("kimi_category_chosen", "true");
    } catch {}
  };

  const setHasChosenCategory = (chosen: boolean) => {
    setHasChosenCategoryState(chosen);
    try {
      localStorage.setItem("kimi_category_chosen", chosen ? "true" : "false");
    } catch {}
  };

  return (
    <MediaTypeContext.Provider
      value={{
        activeMediaType,
        setActiveMediaType,
        hasChosenCategory,
        setHasChosenCategory,
        isReady,
      }}
    >
      {children}
    </MediaTypeContext.Provider>
  );
}

export function useMediaType() {
  const context = useContext(MediaTypeContext);
  if (!context) {
    throw new Error("useMediaType must be used within a MediaTypeProvider");
  }
  return context;
}
