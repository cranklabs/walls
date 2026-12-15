/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env"

import type { NextConfig } from "next"

import { getSecurityHeaders } from "./src/lib/security-headers"

const config: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: getSecurityHeaders({
          isDev: process.env.NODE_ENV === "development",
        }),
      },
    ]
  },
  images: {
    localPatterns: [
      // Uploaded avatars carry a `?v=` cache-busting version.
      { pathname: "/avatars/**" },
      // Next's default: any other local image, without a query string.
      { pathname: "**", search: "" },
    ],
    remotePatterns: [
      {
        hostname: "cdn.discordapp.com",
        protocol: "https",
        pathname: "/avatars/**",
      },
      {
        hostname: "lh3.googleusercontent.com",
        protocol: "https",
        pathname: "/a/**",
      },
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "100mb",
    },
  },
}

export default config
