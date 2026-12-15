"use client";
import { Link } from "react-router";
import { Compass, Home, Search } from "lucide-react";
import KimiLogo from "../components/ui/KimiLogo";

/**
 * 404 Not Found page styled with kimi design tokens.
 */
export default function NotFound() {
  return (
    <div className="min-h-[80vh] flex flex-col items-center justify-center px-4 py-16 text-center bg-background text-foreground">
      <KimiLogo size="lg" showText={false} className="mb-6" />
      <p className="text-xs font-bold uppercase tracking-[0.25em] text-primary mb-2">
        Error 404
      </p>
      <h1 className="text-3xl sm:text-5xl font-display font-extrabold tracking-tight mb-3">
        Page Not Found
      </h1>
      <p className="text-sm sm:text-base text-muted-foreground max-w-md mb-8">
        The stream, title, or route you are looking for doesn&apos;t exist or has been moved.
      </p>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-lg shadow-primary/25"
        >
          <Home className="w-4 h-4" /> Go Home
        </Link>
        <Link
          to="/discover"
          className="px-5 py-2.5 rounded-xl bg-card hover:bg-secondary border border-border text-foreground text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <Compass className="w-4 h-4" /> Discover
        </Link>
        <Link
          to="/search"
          className="px-5 py-2.5 rounded-xl bg-card hover:bg-secondary border border-border text-foreground text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <Search className="w-4 h-4" /> Search
        </Link>
      </div>
    </div>
  );
}
