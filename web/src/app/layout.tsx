import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import Providers from "../components/Providers";

export const metadata: Metadata = {
  title: "kimi - Streaming & Discovery",
  description: "Watch, discover and track anime, movies, and TV series seamlessly on kimi.",
  manifest: "/manifest.json",
  icons: {
    icon: "/pwa-icon.svg",
    apple: "/pwa-icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#8b5cf6",
};

export default function RootAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  );
}
