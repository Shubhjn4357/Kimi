"use client";
import { useEffect, useState, useMemo } from "react";
import HeroBanner, { HeroData } from "../components/ui/HeroBanner";
import Carousel from "../components/ui/Carousel";
import ContinueWatchingSection from "../components/ui/ContinueWatchingSection";
import RecommendationsSection from "../components/ui/RecommendationsSection";
import { fetchMalRanking, MalAnime } from "../api/mal";
import { AnimeProp } from "../components/ui/AnimeCard";
import { HeroBannerSkeleton, CarouselSkeleton } from "../components/ui/Skeletons";
import { getFormattedAnimeTitles } from "../utils/title";
import { useMediaType } from "../context/MediaTypeContext";
import {
  fetchAnikotoCatalog,
  fetchKimiFeeds,
  KimiCategorizedFeeds,
  mapAnikotoCardToProp,
  mapKimiItemToCardProp,
} from "../api/kimi";
import {
  fetchPopularMovies,
  fetchTopRatedMovies,
  fetchNowPlayingMovies,
  fetchTrendingMovies,
  fetchPopularTv,
  fetchTopRatedTv,
  fetchAiringTv,
  fetchTrendingTv,
  mapTmdbMovieToProp,
  mapTmdbTvToProp,
  getTmdbImageUrl,
  TmdbMovie,
  TmdbTvShow,
} from "../api/tmdb";

const ANIME_RANKING_CATEGORIES = [
  { id: "airing", title: "Top Airing Anime", type: "airing" },
  { id: "bypopularity", title: "Top Anime by Popularity", type: "bypopularity" },
  { id: "upcoming", title: "Top Upcoming Anime", type: "upcoming" },
  { id: "favorite", title: "Top Favorited Anime", type: "favorite" },
  { id: "tv", title: "Top Anime TV Series", type: "tv" },
  { id: "movie", title: "Top Anime Movies", type: "movie" },
];

export default function Home() {
  const { activeMediaType } = useMediaType();
  const [animeRankings, setAnimeRankings] = useState<Record<string, AnimeProp[]>>({});
  const [animeLoading, setAnimeLoading] = useState(true);

  // Movie state
  const [popularMovies, setPopularMovies] = useState<TmdbMovie[]>([]);
  const [topRatedMovies, setTopRatedMovies] = useState<TmdbMovie[]>([]);
  const [nowPlayingMovies, setNowPlayingMovies] = useState<TmdbMovie[]>([]);
  const [trendingMovies, setTrendingMovies] = useState<TmdbMovie[]>([]);
  const [moviesLoading, setMoviesLoading] = useState(false);
  const [moviesError, setMoviesError] = useState<string | null>(null);

  // TV Series state
  const [popularTv, setPopularTv] = useState<TmdbTvShow[]>([]);
  const [topRatedTv, setTopRatedTv] = useState<TmdbTvShow[]>([]);
  const [airingTv, setAiringTv] = useState<TmdbTvShow[]>([]);
  const [trendingTv, setTrendingTv] = useState<TmdbTvShow[]>([]);
  const [tvLoading, setTvLoading] = useState(false);
  const [tvError, setTvError] = useState<string | null>(null);

  // kimi Scraped Categorized Feeds (nyaa.si + ext.to + torrentio) & Anikoto Home sections
  const [kimiFeeds, setKimiFeeds] = useState<KimiCategorizedFeeds | null>(null);
  const [kimiLoading, setKimiLoading] = useState(true);
  const [anikotoSections, setAnikotoSections] = useState<{
    updated: AnimeProp[];
    added: AnimeProp[];
    completed: AnimeProp[];
  }>({ updated: [], added: [], completed: [] });
  const [anikotoLoading, setAnikotoLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setKimiLoading(true);
    fetchKimiFeeds(activeMediaType)
      .then((data) => {
        if (active) setKimiFeeds(data);
      })
      .catch(() => {
        if (active) setKimiFeeds(null);
      })
      .finally(() => {
        if (active) setKimiLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeMediaType]);

  useEffect(() => {
    if (activeMediaType !== "anime") return;
    let active = true;
    setAnikotoLoading(true);
    Promise.all([
      fetchAnikotoCatalog("updated", 1),
      fetchAnikotoCatalog("added", 1),
      fetchAnikotoCatalog("completed", 1),
    ])
      .then(([upd, add, comp]) => {
        if (!active) return;
        setAnikotoSections({
          updated: upd.items.map(mapAnikotoCardToProp),
          added: add.items.map(mapAnikotoCardToProp),
          completed: comp.items.map(mapAnikotoCardToProp),
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAnikotoLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeMediaType]);

  // Fetch real Anime API data when viewing Anime mode
  useEffect(() => {
    let isMounted = true;

    async function loadAnimeData() {
      setAnimeLoading(true);

      const formatAnime = (items: MalAnime[]) =>
        items.map((item) => {
          const titles = getFormattedAnimeTitles(item);
          return {
            id: item.id.toString(),
            title: titles.title,
            subtitle: titles.subtitle,
            image: item.main_picture?.large || item.main_picture?.medium,
            score: item.mean || "N/A",
            type: item.media_type?.toUpperCase() || "TV",
            rating: item.rating,
            genres: item.genres?.map((g: any) => (typeof g === "string" ? g : g.name)) || [],
          };
        });

      try {
        const priorityCats = ANIME_RANKING_CATEGORIES.slice(0, 3);
        const remainingCats = ANIME_RANKING_CATEGORIES.slice(3);

        const priorityResults = await Promise.all(
          priorityCats.map((cat) => fetchMalRanking(cat.type, 15))
        );

        if (!isMounted) return;

        const initialRankings: Record<string, AnimeProp[]> = {};
        priorityCats.forEach((cat, index) => {
          initialRankings[cat.id] = formatAnime(priorityResults[index]);
        });

        setAnimeRankings(initialRankings);
        setAnimeLoading(false);

        const remainingResults = await Promise.all(
          remainingCats.map((cat) => fetchMalRanking(cat.type, 15))
        );

        if (!isMounted) return;

        const fullRankings: Record<string, AnimeProp[]> = { ...initialRankings };
        remainingCats.forEach((cat, index) => {
          fullRankings[cat.id] = formatAnime(remainingResults[index]);
        });

        setAnimeRankings(fullRankings);
      } catch (err) {
        console.error("Failed to load anime data:", err);
        if (isMounted) setAnimeLoading(false);
      }
    }

    loadAnimeData();

    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch real Movies API data when switching to Movie mode
  useEffect(() => {
    if (activeMediaType !== "movie") return;
    let isMounted = true;

    async function loadMoviesData() {
      setMoviesLoading(true);
      setMoviesError(null);
      try {
        const [pop, top, now, trend] = await Promise.all([
          fetchPopularMovies(),
          fetchTopRatedMovies(),
          fetchNowPlayingMovies(),
          fetchTrendingMovies("day"),
        ]);
        if (!isMounted) return;

        setPopularMovies(pop);
        setTopRatedMovies(top);
        setNowPlayingMovies(now);
        setTrendingMovies(trend);
      } catch (err) {
        console.error("Failed to load Movies from TMDB API:", err);
        if (isMounted) setMoviesError("Failed to load movie lists.");
      } finally {
        if (isMounted) setMoviesLoading(false);
      }
    }

    loadMoviesData();
    return () => {
      isMounted = false;
    };
  }, [activeMediaType]);

  // Fetch real TV Series API data when switching to TV mode
  useEffect(() => {
    if (activeMediaType !== "tv") return;
    let isMounted = true;

    async function loadTvData() {
      setTvLoading(true);
      setTvError(null);
      try {
        const [pop, top, air, trend] = await Promise.all([
          fetchPopularTv(),
          fetchTopRatedTv(),
          fetchAiringTv(),
          fetchTrendingTv("day"),
        ]);
        if (!isMounted) return;

        setPopularTv(pop);
        setTopRatedTv(top);
        setAiringTv(air);
        setTrendingTv(trend);
      } catch (err) {
        console.error("Failed to load TV Series from TMDB API:", err);
        if (isMounted) setTvError("Failed to load TV series lists.");
      } finally {
        if (isMounted) setTvLoading(false);
      }
    }

    loadTvData();
    return () => {
      isMounted = false;
    };
  }, [activeMediaType]);

  const animePool = useMemo(() => {
    return Object.values(animeRankings).flat();
  }, [animeRankings]);

  // Compute Hero Banner depending on active MediaType
  const heroSlides: HeroData[] = useMemo(() => {
    if (activeMediaType === "movie") {
      const pool = (trendingMovies.length > 0 ? trendingMovies : popularMovies).slice(0, 8);
      if (pool.length > 0) {
        return pool.map((m) => ({
          id: m.id.toString(),
          title: m.title,
          subtitle: m.release_date?.substring(0, 4) || "Movie",
          description: m.overview || "Explore blockbuster movies streaming in high quality.",
          coverImage: getTmdbImageUrl(m.backdrop_path || m.poster_path, "original"),
          genres: ["Movie", "Trending"],
          rating: m.vote_average ? m.vote_average.toFixed(1) : "N/A",
          year: m.release_date?.substring(0, 4) || new Date().getFullYear().toString(),
          type: "Movie",
        }));
      }
    }
    if (activeMediaType === "tv") {
      const pool = (trendingTv.length > 0 ? trendingTv : popularTv).slice(0, 8);
      if (pool.length > 0) {
        return pool.map((t) => ({
          id: t.id.toString(),
          title: t.name,
          subtitle: t.first_air_date?.substring(0, 4) || "TV Series",
          description: t.overview || "Binge-watch trending TV series and top rated shows.",
          coverImage: getTmdbImageUrl(t.backdrop_path || t.poster_path, "original"),
          genres: ["TV Series", "Trending"],
          rating: t.vote_average ? t.vote_average.toFixed(1) : "N/A",
          year: t.first_air_date?.substring(0, 4) || new Date().getFullYear().toString(),
          type: "TV",
        }));
      }
    }
    const animeHeroes = (animeRankings["airing"] || animeRankings["bypopularity"] || []).slice(0, 8);
    if (animeHeroes.length > 0) {
      return animeHeroes.map((a) => ({
        id: a.id.toString(),
        title: a.title,
        subtitle: a.subtitle,
        description: "Explore top-rated seasonal anime series, trending releases and timeless classics streaming right now.",
        coverImage: a.image || "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=1600&h=900&fit=crop",
        genres: a.genres || ["Trending", "Popular"],
        rating: String(a.score || "N/A"),
        year: new Date().getFullYear().toString(),
        type: a.type || "ANIME",
      }));
    }
    return [{
      id: "1",
      title: "Discover Anime",
      description: "Loading streaming highlights...",
      coverImage: "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=1600&h=900&fit=crop",
      genres: ["Anime"],
      rating: "N/A",
      year: new Date().getFullYear().toString(),
      type: "ANIME",
    }];
  }, [activeMediaType, animeRankings, trendingMovies, popularMovies, trendingTv, popularTv]);

  if (
    (activeMediaType === "anime" && animeLoading) ||
    (activeMediaType === "movie" && moviesLoading) ||
    (activeMediaType === "tv" && tvLoading)
  ) {
    return (
      <div className="flex flex-col gap-6 pb-12 min-h-screen bg-[#09090b]">
        <HeroBannerSkeleton />
        <div className="flex flex-col gap-4 mt-[-40px] md:mt-[-60px] z-10 relative px-4 md:px-12">
          <CarouselSkeleton title="Loading Content..." />
          <CarouselSkeleton title="Popular Highlights..." />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-16 min-h-screen bg-[#09090b]">
      {/* Single Cinematic Hero Banner */}
      <HeroBanner items={heroSlides} />

      {/* Content Sections directly below single hero */}
      <div className="flex flex-col gap-8 z-10 relative">
        {/* Active Content: ANIME (Real MAL API) */}
        {activeMediaType === "anime" && (
          <>
            <ContinueWatchingSection />
            <RecommendationsSection candidatePool={animePool} />

            {kimiLoading ? (
              <CarouselSkeleton title="Scraped Trending (nyaa.si & ext.to)" />
            ) : (
              kimiFeeds &&
              kimiFeeds.buckets.trending.length > 0 && (
                <Carousel
                  title="Scraped Trending (nyaa.si & ext.to)"
                  items={kimiFeeds.buckets.trending.map(mapKimiItemToCardProp)}
                  layout="portrait"
                />
              )
            )}
            {kimiFeeds && kimiFeeds.buckets.latest.length > 0 && (
              <Carousel
                title="Latest Scraped Releases"
                items={kimiFeeds.buckets.latest.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {anikotoLoading ? (
              <CarouselSkeleton title="Latest Episode Updates (Anikoto)" />
            ) : (
              <>
                {anikotoSections.updated.length > 0 && (
                  <Carousel
                    title="Latest Episode Updates (Anikoto)"
                    items={anikotoSections.updated}
                    layout="portrait"
                  />
                )}
                {anikotoSections.added.length > 0 && (
                  <Carousel
                    title="New Releases (Anikoto)"
                    items={anikotoSections.added}
                    layout="portrait"
                  />
                )}
                {anikotoSections.completed.length > 0 && (
                  <Carousel
                    title="Just Completed (Anikoto)"
                    items={anikotoSections.completed}
                    layout="portrait"
                  />
                )}
              </>
            )}

            {ANIME_RANKING_CATEGORIES.map((cat) => {
              const items = animeRankings[cat.id];
              if (!items || items.length === 0) return null;

              return (
                <Carousel
                  key={cat.id}
                  title={cat.title}
                  items={items}
                  layout="portrait"
                />
              );
            })}
          </>
        )}

        {/* Active Content: MOVIES (Scraped + TMDB API) */}
        {activeMediaType === "movie" && (
          <>
            <ContinueWatchingSection />
            {kimiFeeds && kimiFeeds.buckets.trending.length > 0 && (
              <Carousel
                title="Top Seeded Movies"
                items={kimiFeeds.buckets.trending.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {kimiFeeds && kimiFeeds.buckets.latest.length > 0 && (
              <Carousel
                title="Latest Scraped Movies"
                items={kimiFeeds.buckets.latest.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {kimiFeeds && kimiFeeds.buckets.uhd4k.length > 0 && (
              <Carousel
                title="4K UHD Releases"
                items={kimiFeeds.buckets.uhd4k.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {moviesError && !kimiFeeds?.buckets.trending.length ? (
              <p className="p-8 text-center text-rose-400 font-medium">{moviesError}</p>
            ) : (
              <>
                {popularMovies.length > 0 && (
                  <Carousel
                    title="Popular Blockbusters"
                    items={popularMovies.map(mapTmdbMovieToProp)}
                    layout="portrait"
                  />
                )}
                {nowPlayingMovies.length > 0 && (
                  <Carousel
                    title="Now Playing in Theaters"
                    items={nowPlayingMovies.map(mapTmdbMovieToProp)}
                    layout="portrait"
                  />
                )}
                {topRatedMovies.length > 0 && (
                  <Carousel
                    title="Top Rated Movies"
                    items={topRatedMovies.map(mapTmdbMovieToProp)}
                    layout="portrait"
                  />
                )}
                {trendingMovies.length > 0 && (
                  <Carousel
                    title="Trending Today"
                    items={trendingMovies.map(mapTmdbMovieToProp)}
                    layout="portrait"
                  />
                )}
              </>
            )}
          </>
        )}

        {/* Active Content: TV SERIES (Scraped + TMDB API) */}
        {activeMediaType === "tv" && (
          <>
            <ContinueWatchingSection />
            {kimiFeeds && kimiFeeds.buckets.trending.length > 0 && (
              <Carousel
                title="Top Seeded Series"
                items={kimiFeeds.buckets.trending.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {kimiFeeds && kimiFeeds.buckets.latest.length > 0 && (
              <Carousel
                title="Latest Scraped Episodes & Packs"
                items={kimiFeeds.buckets.latest.map(mapKimiItemToCardProp)}
                layout="portrait"
              />
            )}
            {tvError && !kimiFeeds?.buckets.trending.length ? (
              <p className="p-8 text-center text-rose-400 font-medium">{tvError}</p>
            ) : (
              <>
                {popularTv.length > 0 && (
                  <Carousel
                    title="Popular TV Series"
                    items={popularTv.map(mapTmdbTvToProp)}
                    layout="portrait"
                  />
                )}
                {airingTv.length > 0 && (
                  <Carousel
                    title="Currently Airing Shows"
                    items={airingTv.map(mapTmdbTvToProp)}
                    layout="portrait"
                  />
                )}
                {topRatedTv.length > 0 && (
                  <Carousel
                    title="Top Rated TV Series"
                    items={topRatedTv.map(mapTmdbTvToProp)}
                    layout="portrait"
                  />
                )}
                {trendingTv.length > 0 && (
                  <Carousel
                    title="Trending Series"
                    items={trendingTv.map(mapTmdbTvToProp)}
                    layout="portrait"
                  />
                )}
                {kimiFeeds && kimiFeeds.buckets.trending.length > 0 && (
                  <Carousel
                    title="Top Seeded Series (ext.to)"
                    items={kimiFeeds.buckets.trending.map(mapKimiItemToCardProp)}
                    layout="portrait"
                  />
                )}
                {kimiFeeds && kimiFeeds.buckets.latest.length > 0 && (
                  <Carousel
                    title="Latest Scraped Episodes & Packs"
                    items={kimiFeeds.buckets.latest.map(mapKimiItemToCardProp)}
                    layout="portrait"
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

