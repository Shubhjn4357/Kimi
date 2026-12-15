"use client";
import { Link, useLocation } from "react-router";
import { Home, Search, Compass, Bookmark, Server } from "lucide-react";
import { cn } from "../../utils/cn";
import { useBackend } from "../../context/BackendContext";

const NAV_ITEMS = [
  { name: "Home", path: "/", icon: Home },
  { name: "Search", path: "/search", icon: Search },
  { name: "Discover", path: "/discover", icon: Compass },
  { name: "Watchlist", path: "/watchlist", icon: Bookmark },
  { name: "Connect", path: "/connections", icon: Server },
];

export default function BottomNav({ className }: { className?: string }) {
  const location = useLocation();
  const { status } = useBackend();

  return (
    <nav
      className={cn(
        "fixed bottom-0 left-0 right-0 h-16 bg-background/95 backdrop-blur-xl border-t border-border/60 z-50 pb-safe transition-all",
        className
      )}
    >
      <div className="grid grid-cols-5 items-center h-full px-1 max-w-lg mx-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = location.pathname === item.path;
          const Icon = item.icon;

          return (
            <Link
              key={item.name}
              to={item.path}
              className="relative flex flex-col items-center justify-center h-full gap-1 active:scale-95 transition-transform touch-manipulation cursor-pointer"
            >
              <div
                className={cn(
                  "relative flex items-center justify-center w-10 h-6 rounded-full transition-all duration-200",
                  isActive ? "bg-primary/20 text-primary font-bold" : "text-muted-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "w-4 h-4 transition-transform duration-200",
                    isActive ? "scale-110 text-primary" : "text-muted-foreground"
                  )}
                />
                {item.path === "/connections" && (
                  <span
                    className={cn(
                      "absolute -top-0.5 right-1 w-2 h-2 rounded-full",
                      status === "connected"
                        ? "bg-emerald-400"
                        : status === "connecting"
                        ? "bg-amber-400 animate-pulse"
                        : "bg-rose-400"
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "text-[10px] font-medium tracking-tight transition-colors",
                  isActive ? "text-primary font-semibold" : "text-muted-foreground"
                )}
              >
                {item.name}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
