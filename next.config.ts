import type { NextConfig } from "next";
import withBundleAnalyzer from "@next/bundle-analyzer";
import path from "path";

const isProduction = process.env.NODE_ENV === "production";

const PWA_REVALIDATE_PATHS = [
  "/manifest.webmanifest",
  "/pwa-icon-192.png",
  "/pwa-icon-512.png",
  "/pwa-icon-maskable-512.png",
  "/apple-icon.png",
];

const nextConfig: NextConfig = {
  // Lets a phone on the same Wi-Fi load dev assets (HMR, JS chunks) from the LAN IP; any host on 192.168.1.x,
  // since the Mac's DHCP address changes
  allowedDevOrigins: ["192.168.1.*"],
  // No dev "N" badge in the corner: it covers the chat composer on phones. Build errors still show.
  devIndicators: false,
  // AGENTS.md is hand-written and shared by every coding agent: keep `next dev` from adding its own blocks to it
  // (agentUpgrade below does the same for upgrade reminders)
  agentRules: false,
  turbopack: {
    root: path.resolve(__dirname),
  },
  typescript: {
    tsconfigPath: "./tsconfig.next.json",
  },
  // Generate build ID based on timestamp to force cache invalidation
  generateBuildId: async () => {
    return `build-${Date.now()}`;
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      {
        protocol: "https",
        hostname: "fastly.picsum.photos",
      },
      {
        protocol: "https",
        hostname: "kamala.vn",
      },
      {
        protocol: "https",
        hostname: "zelenespa.com",
      },
    ],
    formats: ["image/webp", "image/avif"],
    minimumCacheTTL: 60,
  },
  experimental: {
    optimizePackageImports: ["framer-motion", "lucide-react"],
    agentUpgrade: false,
  },
  compiler: {
    removeConsole: {
      exclude: ["error"],
    },
  },
  // The private News inbox lived at /feed-ingestion before ADR-0019; keep old bookmarks and PWA shortcuts working
  async redirects() {
    return [
      { source: "/feed-ingestion", destination: "/news", permanent: true },
      { source: "/feed-ingestion/:path*", destination: "/news/:path*", permanent: true },
    ];
  },
  // Agents read a Publication as Markdown (ADR-0022): `/p/<token>.md`, or `Accept: text/markdown` on the link
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/p/:token.md", destination: "/p/:token/markdown" },
        { source: "/p/:token/l/:slug.md", destination: "/p/:token/l/:slug/markdown" },
        {
          source: "/p/:token",
          has: [{ type: "header", key: "accept", value: "(.*)text/markdown(.*)" }],
          destination: "/p/:token/markdown",
        },
        {
          source: "/p/:token/l/:slug",
          has: [{ type: "header", key: "accept", value: "(.*)text/markdown(.*)" }],
          destination: "/p/:token/l/:slug/markdown",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
        ],
      },
      // Cache fonts
      {
        source: "/fonts/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      // Cache images
      {
        source: "/images/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      // Don't cache HTML pages - always revalidate
      {
        source: "/:path*.html",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
        ],
      },
      // Service worker should always revalidate
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
      // Revalidate PWA manifest & install icons so updated branding isn't trapped in browser/CDN cache
      ...PWA_REVALIDATE_PATHS.map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
        ],
      })),
      // API routes default cache settings (allow custom route-level Cache-Control headers)
      {
        source: "/api/((?!v1/roadmaps).*)*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate",
          },
        ],
      },
    ];
  },
};

const bundleAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

export default bundleAnalyzer(nextConfig);
