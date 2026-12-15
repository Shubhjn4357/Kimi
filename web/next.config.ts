import type { NextConfig } from "next";
import path from "node:path";

const routerShimPath = path.resolve(process.cwd(), "src/lib/router.tsx");

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      "react-router": routerShimPath,
    };
    return config;
  },
  turbopack: {
    resolveAlias: {
      "react-router": "./src/lib/router.tsx",
    },
  },
};

export default nextConfig;
