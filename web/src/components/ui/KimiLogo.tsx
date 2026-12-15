"use client";
import { cn } from "../../utils/cn";

interface KimiLogoProps {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  textClassName?: string;
  className?: string;
}

const SIZE_MAP = {
  sm: "w-8 h-8 rounded-xl",
  md: "w-9 h-9 rounded-xl",
  lg: "w-20 h-20 rounded-[28px]",
};

/**
 * Reusable kimi brand mark using design tokens and the custom SVG icon.
 */
export default function KimiLogo({
  size = "md",
  showText = true,
  textClassName,
  className,
}: KimiLogoProps) {
  return (
    <div className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <div
        className={cn(
          "bg-card border border-border/60 flex items-center justify-center shrink-0 shadow-lg shadow-primary/20 overflow-hidden",
          SIZE_MAP[size]
        )}
      >
        <img
          src="/pwa-icon.svg"
          alt="kimi logo"
          className="w-full h-full object-cover pointer-events-none"
        />
      </div>
      {showText && (
        <span
          className={cn(
            "font-display font-extrabold text-xl tracking-tight text-foreground",
            textClassName
          )}
        >
          ki<span className="text-primary">mi</span>
        </span>
      )}
    </div>
  );
}
