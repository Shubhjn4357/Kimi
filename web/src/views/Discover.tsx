"use client";
import { useState, useEffect, useMemo } from "react";
import { Compass, Loader2, Sparkles, Filter, Layers } from "lucide-react";
import { ANIME_GENRES, fetchAnimeByGenre, fetchMalRanking, Genre } from "../api/mal";
import AnimeCard, { AnimeProp } from "../components/ui/AnimeCard";
import { AnimeCardSkeleton } from "../components/ui/Skeletons";
import { useMediaType } from "../context/MediaTypeContext";
import {
  fetchAnikotoCatalog,
  fetchKimiFeeds,
  KimiCategorizedFeeds,
  mapAnikotoCardToProp,
  mapKimiItemToCardProp,
} from "../api/kimi";
import {
  fetchMovieGenres,
  fetchTvGenres,
  fetchMoviesByGenre,
  fetchTvByGenre,
  mapTmdbMovieToProp,
  mapTmdbTvToProp,
  TmdbGenre,
} from "../api/tmdb";

export type FormatFilter =
  | "all"
  | "2160p"
  | "1080p"
  | "720p"
  | "dual"
  | "sub"
  | "dub"
  | "hevc"
  | "batch";

const FORMAT_FILTERS: { id: FormatFilter; label: string }[] = [
  { id: "all", label: "All Formats" },
  { id: "2160p", label: "4K / 2160p" },
  { id: "1080p", label: "1080p HD" },
  { id: "720p", label: "720p" },
  { id: "dual", label: "Dual Audio" },
  { id: "sub", label: "Subbed" },
  { id: "dub", label: "Dubbed" },
  { id: "hevc", label: "HEVC / x265" },
  { id: "batch", label: "Batches / Packs" },
];

export default function Discover() {
  const { activeMediaType } = useMediaType();
  const [discoverMode, setDiscoverMode] = useState<"browse" | "genres" | "formats">("genres");
  const [selectedBrowse, setSelectedBrowse] = useState({
    id: "updated",
    label: "Updated",
    malType: "airing",
    anikotoSection: "updated",
  });
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");
  const [kimiFeeds, setKimiFeeds] = useState<KimiCategorizedFeeds | null>(null);
  const [kimiLoading, setKimiLoading] = useState(false);
  const [bgScraping, setBgScraping] = useState(false);
  const [scrapePage, setScrapePage] = useState(1);

  useEffect(() => {
    if (discoverMode !== "formats") return;
    let active = true;
    setKimiLoading(true);
    const mergeFeeds = (prev: KimiCategorizedFeeds | null, next: KimiCategorizedFeeds): KimiCategorizedFeeds => {
      if (!prev) return next;
      const seen = new Set(prev.items.map((i) => i.canonicalKey || i.id));
      const added = next.items.filter((i) => !seen.has(i.canonicalKey || i.id));
      return { ...next, items: [...prev.items, ...added] };
    };
    setScrapePage(1);
    (async () => {
      try {
        const first = await fetchKimiFeeds(activeMediaType, false, 1);
        if (!active) return;
        if (first) setKimiFeeds(first);
        setKimiLoading(false);

        setBgScraping(true);
        for (let p = 2; p <= 4 && active; p++) {
          const more = await fetchKimiFeeds(activeMediaType, false, p);
          if (!active) break;
          if (more && more.items.length > 0) {
            setKimiFeeds((prev) => mergeFeeds(prev, more));
            setScrapePage(p);
          }
        }
      } catch {
        if (active) setKimiLoading(false);
      } finally {
        if (active) {
          setKimiLoading(false);
          setBgScraping(false);
        }
      }
    })();
    if (false) fetchKimiFeeds(activeMediaType).then((data) => {
      if (active) {
        setKimiFeeds(data);
        setKimiLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [activeMediaType, discoverMode]);

  const handleScanMore = async () => {
    if (bgScraping) return;
    const nextP = scrapePage + 1;
    setBgScraping(true);
    try {
      const more = await fetchKimiFeeds(activeMediaType, true, nextP);
      if (more && more.items.length > 0) {
        setKimiFeeds((prev) => {
          if (!prev) return more;
          const seen = new Set(prev.items.map((i) => i.canonicalKey || i.id));
          const added = more.items.filter((i) => !seen.has(i.canonicalKey || i.id));
          return { ...more, items: [...prev.items, ...added] };
        });
        setScrapePage(nextP);
      }
    } finally {
      setBgScraping(false);
    }
  };

  const filteredScrapedItems = useMemo(() => {
    const items = kimiFeeds?.items || [];
    const filtered = items.filter((item) => {
      if (formatFilter === "all") return true;
      if (formatFilter === "2160p") return item.sources.some((s) => s.parsed.resolution === "2160p");
      if (formatFilter === "1080p") return item.sources.some((s) => s.parsed.resolution === "1080p");
      if (formatFilter === "720p") return item.sources.some((s) => s.parsed.resolution === "720p");
      if (formatFilter === "dual") return item.sources.some((s) => s.parsed.audioType === "dual");
      if (formatFilter === "sub") return item.sources.some((s) => s.parsed.audioType === "sub");
      if (formatFilter === "dub") return item.sources.some((s) => s.parsed.audioType === "dub");
      if (formatFilter === "hevc") return item.sources.some((s) => /hevc|x265|h265/i.test(s.parsed.codec));
      if (formatFilter === "batch") return item.sources.some((s) => s.parsed.isBatch);
      return true;
    });
    return filtered.map(mapKimiItemToCardProp);
  }, [kimiFeeds, formatFilter]);

  // Anime Genre State
  const [selectedAnimeGenre, setSelectedAnimeGenre] = useState<Genre>(ANIME_GENRES[0]);

  // TMDB Genre Lists & Selection
  const [tmdbGenres, setTmdbGenres] = useState<TmdbGenre[]>([]);
  const [selectedTmdbGenre, setSelectedTmdbGenre] = useState<TmdbGenre | null>(null);

  // Content List State
  const [itemList, setItemList] = useState<AnimeProp[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(true);

  // Load TMDB Genres when activeMediaType changes to 'movie' or 'tv'
  useEffect(() => {
    if (activeMediaType === "anime") return;
    let isMounted = true;

    async function loadGenres() {
      try {
        const genres = activeMediaType === "movie" ? await fetchMovieGenres() : await fetchTvGenres();
        if (!isMounted) return;
        setTmdbGenres(genres);
        if (genres.length > 0) {
          setSelectedTmdbGenre(genres[0]);
        }
      } catch (err) {
        console.error("Failed to load TMDB genres:", err);
      }
    }

    loadGenres();
    return () => {
      isMounted = false;
    };
  }, [activeMediaType]);

  // Load items when activeMediaType or selected genre changes
  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setPage(1);
    setHasMore(true);

    async function loadGenreItems() {
      try {
        if (activeMediaType === "anime") {
          const anikotoRes = discoverMode === "browse" ? await fetchAnikotoCatalog(selectedBrowse.anikotoSection, 1) : null;
          if (!isMounted) return;
          if (anikotoRes && anikotoRes.items.length > 0) {
            const mapped = anikotoRes.items.map(mapAnikotoCardToProp);
            setItemList(mapped);
            if (mapped.length < 18) setHasMore(false);
            return;
          }
          const res = discoverMode === "browse" ? await fetchMalRanking(selectedBrowse.malType, 24, 0) : await fetchAnimeByGenre(selectedAnimeGenre.id, 1, 24);
          if (!isMounted) return;

          const mapped: AnimeProp[] = res.map((item) => ({
            id: item.id.toString(),
            title: item.title,
            subtitle: item.alternative_titles?.ja || item.alternative_titles?.en || "",
            image: item.main_picture?.large || item.main_picture?.medium || "",
            score: item.mean || "N/A",
            type: item.media_type?.toUpperCase() || "TV",
            rating: item.rating,
            genres: item.genres?.map((g) => g.name) || [],
          }));

          setItemList(mapped);
          if (mapped.length < 20) setHasMore(false);
        } else if (activeMediaType === "movie" && selectedTmdbGenre) {
          const movies = await fetchMoviesByGenre(selectedTmdbGenre.id, 1);
          if (!isMounted) return;
          const mapped = movies.map(mapTmdbMovieToProp);
          setItemList(mapped);
          if (mapped.length < 20) setHasMore(false);
        } else if (activeMediaType === "tv" && selectedTmdbGenre) {
          const tvShows = await fetchTvByGenre(selectedTmdbGenre.id, 1);
          if (!isMounted) return;
          const mapped = tvShows.map(mapTmdbTvToProp);
          setItemList(mapped);
          if (mapped.length < 20) setHasMore(false);
        }
      } catch (err) {
        console.error("Failed to fetch genre items:", err);
        if (isMounted) setItemList([]);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadGenreItems();

    return () => {
      isMounted = false;
    };
  }, [selectedAnimeGenre, selectedTmdbGenre, activeMediaType, discoverMode, selectedBrowse]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = page + 1;

    try {
      let mapped: AnimeProp[] = [];
      if (activeMediaType === "anime") {
        const res = await fetchAnimeByGenre(selectedAnimeGenre.id, nextPage, 24);
        mapped = res.map((item) => ({
          id: item.id.toString(),
          title: item.title,
          subtitle: item.alternative_titles?.ja || item.alternative_titles?.en || "",
          image: item.main_picture?.large || item.main_picture?.medium || "",
          score: item.mean || "N/A",
          type: item.media_type?.toUpperCase() || "TV",
          rating: item.rating,
          genres: item.genres?.map((g) => g.name) || [],
        }));
      } else if (activeMediaType === "movie" && selectedTmdbGenre) {
        const movies = await fetchMoviesByGenre(selectedTmdbGenre.id, nextPage);
        mapped = movies.map(mapTmdbMovieToProp);
      } else if (activeMediaType === "tv" && selectedTmdbGenre) {
        const tvShows = await fetchTvByGenre(selectedTmdbGenre.id, nextPage);
        mapped = tvShows.map(mapTmdbTvToProp);
      }

      if (mapped.length === 0) {
        setHasMore(false);
      } else {
        setItemList((prev) => {
          const existingIds = new Set(prev.map((a) => a.id));
          const newItems = mapped.filter((a) => !existingIds.has(a.id));
          return [...prev, ...newItems];
        });
        setPage(nextPage);
        if (mapped.length < 20) setHasMore(false);
      }
    } catch (err) {
      console.error("Failed to load more items:", err);
    } finally {
      setLoadingMore(false);
    }
  };

  const currentGenreName =
    activeMediaType === "anime"
      ? selectedAnimeGenre.name
      : selectedTmdbGenre?.name || "Genre";

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 md:p-8 max-w-7xl mx-auto w-full min-h-screen pb-16 bg-[#09090b]">
      {/* Page Header */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/10 text-primary">
            <Compass className="w-6 h-6" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white capitalize">
            Discover {activeMediaType === "anime" ? "Anime" : activeMediaType === "movie" ? "Movies" : "TV Series"}
          </h1>
        </div>
        <p className="text-sm text-muted-foreground pl-0.5">
          Browse top rated {activeMediaType} releases by genre
        </p>
      </div>

      {/* Mode Toggle + Filter Container */}
      <div className="flex flex-col gap-3 bg-surface p-3 sm:p-4 rounded-2xl border border-border/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider px-1">
            {discoverMode === "genres" ? (
              <>
                <Filter className="w-3.5 h-3.5 text-primary" />
                <span>Select Genre</span>
              </>
            ) : (
              <>
                <Layers className="w-3.5 h-3.5 text-primary" />
                <span>Filter by Format &amp; Quality</span>
              </>
            )}
          </div>

          <div className="inline-flex p-1 rounded-xl bg-background border border-border/60 gap-1">
            {activeMediaType === "anime" && (
              <button
                onClick={() => setDiscoverMode("browse")}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${discoverMode === "browse" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                Status &amp; Types
              </button>
            )}
            <button
              onClick={() => setDiscoverMode("genres")}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                discoverMode === "genres"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Genres
            </button>
            <button
              onClick={() => setDiscoverMode("formats")}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                discoverMode === "formats"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Scraped Formats
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {discoverMode === "browse" && activeMediaType === "anime"
            ? [
                { id: "home", label: "Anikoto Home", malType: "airing", anikotoSection: "home" },
                { id: "updated", label: "Updated", malType: "airing", anikotoSection: "updated" },
                { id: "added", label: "Added", malType: "airing", anikotoSection: "added" },
                { id: "popular", label: "Popular", malType: "bypopularity", anikotoSection: "popular" },
                { id: "upcoming", label: "Upcoming", malType: "upcoming", anikotoSection: "upcoming" },
                { id: "ongoing", label: "Ongoing", malType: "airing", anikotoSection: "ongoing" },
                { id: "completed", label: "Completed", malType: "all", anikotoSection: "completed" },
                { id: "tv", label: "TV", malType: "tv", anikotoSection: "type/tv" },
                { id: "movie", label: "Movie", malType: "movie", anikotoSection: "type/movie" },
                { id: "ona", label: "ONA", malType: "tv", anikotoSection: "type/ona" },
                { id: "ova", label: "OVA", malType: "ova", anikotoSection: "type/ova" },
                { id: "special", label: "Special", malType: "special", anikotoSection: "type/special" },
                { id: "tv-special", label: "TV Special", malType: "special", anikotoSection: "type/tv-special" },
                { id: "music", label: "Music", malType: "all", anikotoSection: "type/music" },
                { id: "pv", label: "PV", malType: "all", anikotoSection: "type/pv" },
                { id: "cm", label: "CM", malType: "all", anikotoSection: "type/cm" },
                { id: "az", label: "A-Z List", malType: "all", anikotoSection: "az-list/all" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSelectedBrowse(f)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer ${
                    selectedBrowse.id === f.id
                      ? "bg-primary text-primary-foreground font-bold shadow-md shadow-primary/20"
                      : "bg-card text-muted-foreground hover:text-foreground border border-border/50"
                  }`}
                >
                  {f.label}
                </button>
              ))
            : discoverMode === "formats"
            ? FORMAT_FILTERS.map((fmt) => {
                const isSelected = formatFilter === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => setFormatFilter(fmt.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "bg-primary text-primary-foreground font-bold shadow-md shadow-primary/20"
                        : "bg-card text-muted-foreground hover:text-foreground border border-border/50"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })
            : activeMediaType === "anime"
            ? ANIME_GENRES.map((genre) => {
                const isSelected = selectedAnimeGenre.id === genre.id;
                return (
                  <button
                    key={genre.id}
                    onClick={() => setSelectedAnimeGenre(genre)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "bg-primary text-white font-bold shadow-md shadow-primary/20"
                        : "bg-[#18181b] text-muted-foreground hover:text-white border border-white/5"
                    }`}
                  >
                    {genre.name}
                  </button>
                );
              })
            : tmdbGenres.map((genre) => {
                const isSelected = selectedTmdbGenre?.id === genre.id;
                return (
                  <button
                    key={genre.id}
                    onClick={() => setSelectedTmdbGenre(genre)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "bg-primary text-white font-bold shadow-md shadow-primary/20"
                        : "bg-[#18181b] text-muted-foreground hover:text-white border border-white/5"
                    }`}
                  >
                    {genre.name}
                  </button>
                );
              })}
        </div>
      </div>

      {/* Header Indicator */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          <h2 className="text-lg sm:text-xl font-bold font-display text-white">
            {currentGenreName} <span className="capitalize">{activeMediaType}</span>
          </h2>
          {!loading && (
            <span className="text-xs text-muted-foreground bg-[#18181b] px-2.5 py-0.5 rounded-full border border-white/5">
              {itemList.length} items
            </span>
          )}
        </div>
      </div>

      {/* Content Grid */}
      {discoverMode === "formats" ? (
        kimiLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4 md:gap-5">
            {Array.from({ length: 12 }).map((_, i) => (
              <AnimeCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredScrapedItems.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4 md:gap-5">
            <div className="col-span-full flex items-center justify-between text-xs text-muted-foreground px-1">
              <span>{filteredScrapedItems.length} scraped items</span>
              {bgScraping ? (
                <span className="inline-flex items-center gap-1.5 text-primary font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Scraping more sources in background (batch {scrapePage + 1})...
                </span>
              ) : (
                <button
                  onClick={handleScanMore}
                  className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/80 font-semibold cursor-pointer transition-colors"
                >
                  Scan More Sources
                </button>
              )}
            </div>
            {filteredScrapedItems.map((item) => (
              <AnimeCard key={item.id} anime={item} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3">
            <Compass className="w-12 h-12 opacity-40" />
            <p className="text-base font-medium">No scraped items match this format filter</p>
          </div>
        )
      ) : loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4 md:gap-5">
          {Array.from({ length: 18 }).map((_, i) => (
            <AnimeCardSkeleton key={i} />
          ))}
        </div>
      ) : itemList.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4 md:gap-5">
            {itemList.map((item) => (
              <AnimeCard key={item.id} anime={item} />
            ))}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-6">
              <button
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#18181b] hover:bg-white/10 border border-white/10 text-sm font-medium transition-all cursor-pointer disabled:opacity-50 text-white"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Loading...</span>
                  </>
                ) : (
                  <span>Load More {currentGenreName} Items</span>
                )}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3">
          <Compass className="w-12 h-12 opacity-40" />
          <p className="text-base font-medium">No items found for this genre</p>
        </div>
      )}
    </div>
  );
}
