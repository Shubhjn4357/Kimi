"use client";
import React, { useEffect, useRef, useState } from "react";
import { Play, Plus, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { cn } from "../../utils/cn";
import { useWatchlist } from "../../context/WatchlistContext";
import { useMediaType } from "../../context/MediaTypeContext";

export interface HeroData {
  id: string;
  title: string;
  subtitle?: string;
  description: string;
  coverImage: string;
  genres: string[];
  rating: string;
  year: string;
  type?: string;
  linkOverride?: string;
}

interface HeroBannerProps {
  anime?: HeroData;
  items?: HeroData[];
}

export default function HeroBanner({ anime, items }: HeroBannerProps) {
  const slides = items && items.length > 0 ? items : anime ? [anime] : [];
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const dragStartX = useRef<number | null>(null);

  const { activeMediaType } = useMediaType();
  const { isInWatchlist, addToWatchlist, removeFromWatchlist } = useWatchlist();

  useEffect(() => {
    setActiveIndex(0);
  }, [slides.length, activeMediaType]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [slides.length, paused]);

  if (slides.length === 0) return null;
  const current = slides[activeIndex % slides.length] || slides[0];
  const saved = isInWatchlist(current.id);

  const watchLink =
    current.linkOverride ||
    (activeMediaType === "movie" || current.type === "Movie"
      ? `/movie/${current.id}`
      : activeMediaType === "tv" || current.type === "TV"
      ? `/tv/${current.id}`
      : `/anime/${current.id}`);

  const goPrev = () => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % slides.length);

  const handleToggleList = (e: React.MouseEvent) => {
    e.preventDefault();
    if (saved) {
      removeFromWatchlist(current.id);
    } else {
      addToWatchlist({
        id: current.id,
        title: current.title,
        subtitle: current.subtitle,
        image: current.coverImage,
        score: current.rating,
        type: current.type || "TV",
        status: "Plan to Watch",
        genres: current.genres,
      });
    }
  };

  return (
    <div
      className="relative w-full h-[52vh] md:h-[62vh] min-h-[420px] max-h-[640px] flex items-end pb-12 md:pb-16 pt-20 px-6 md:px-12 group overflow-hidden bg-[#09090b] select-none touch-pan-y"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onPointerDown={(e) => {
        dragStartX.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (dragStartX.current === null || slides.length <= 1) return;
        const delta = e.clientX - dragStartX.current;
        dragStartX.current = null;
        if (Math.abs(delta) > 45) {
          if (delta < 0) goNext();
          else goPrev();
        }
      }}
    >
      {/* Cinematic Cover Background */}
      <div className="absolute inset-0 z-0 overflow-hidden">
        <img
          key={current.id + activeIndex}
          src={
            current.coverImage ||
            "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=1600&h=900&fit=crop"
          }
          alt={current.title}
          className="w-full h-full object-cover object-center opacity-85 transition-all duration-700 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090b] via-[#09090b]/50 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090b] via-[#09090b]/45 to-transparent" />
      </div>

      {/* Hero Text Content */}
      <div className="relative z-10 max-w-2xl flex flex-col gap-3 md:gap-4">
        <div className="flex items-center gap-2.5 text-xs font-medium text-white/70 flex-wrap">
          {slides.length > 1 && (
            <span className="px-2 py-0.5 rounded bg-white/15 text-white text-[11px] font-bold tracking-wide">
              #{activeIndex + 1} Spotlight
            </span>
          )}
          {current.type && (
            <span className="px-2 py-0.5 rounded bg-primary/20 text-primary text-[11px] font-bold tracking-wide">
              {current.type}
            </span>
          )}
          {current.year && <span>{current.year}</span>}
          {current.rating && current.rating !== "N/A" && (
            <>
              <span className="w-1 h-1 rounded-full bg-white/40" />
              <span className="text-amber-400 font-bold">★ {current.rating}</span>
            </>
          )}
          {current.genres && current.genres.length > 0 && (
            <>
              <span className="w-1 h-1 rounded-full bg-white/40" />
              <span className="text-white/80 line-clamp-1">{current.genres.slice(0, 3).join(" • ")}</span>
            </>
          )}
        </div>

        <div>
          <h1 className="text-3xl sm:text-5xl md:text-6xl font-display font-bold tracking-tight text-white leading-tight line-clamp-2">
            {current.title}
          </h1>
          {current.subtitle && (
            <p className="text-sm md:text-base font-normal text-white/70 mt-1 line-clamp-1">
              {current.subtitle}
            </p>
          )}
        </div>

        <p className="text-xs sm:text-sm text-white/80 line-clamp-2 md:line-clamp-3 max-w-xl font-normal leading-relaxed">
          {current.description}
        </p>

        <div className="flex items-center gap-3 mt-1">
          <Link
            to={watchLink}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white text-black font-semibold text-sm hover:bg-white/90 active:scale-95 transition-all cursor-pointer shadow-lg shadow-white/5"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Watch Now</span>
          </Link>

          <button
            onClick={handleToggleList}
            className={cn(
              "flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all border cursor-pointer active:scale-95",
              saved
                ? "bg-primary text-white border-primary"
                : "bg-white/10 hover:bg-white/15 text-white border-white/10"
            )}
          >
            {saved ? (
              <>
                <Check className="w-4 h-4" />
                <span>In List</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>My List</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Swipe / Arrow Controls + Pagination Dots */}
      {slides.length > 1 && (
        <>
          <div className="hidden sm:flex items-center gap-2 absolute right-6 md:right-12 bottom-12 md:bottom-16 z-20">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous slide"
              className="p-2.5 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next slide"
              className="p-2.5 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="absolute bottom-4 left-6 md:left-12 z-20 flex items-center gap-1.5">
            {slides.map((s, idx) => (
              <button
                key={s.id + idx}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Slide ${idx + 1}`}
                className={cn(
                  "h-1.5 rounded-full transition-all cursor-pointer",
                  idx === activeIndex ? "w-7 bg-primary" : "w-2 bg-white/30 hover:bg-white/60"
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
