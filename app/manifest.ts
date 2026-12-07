import type { MetadataRoute } from "next";
import { BRAND_TOKENS } from "@/lib/design/brand-tokens";
import { SHARE_QUICK_PATH } from "@/lib/news/paths";
import {
  NEWS_BRAND_ICON_512_SRC,
  NEWS_BRAND_ICON_SRC,
  NEWS_BRAND_MASKABLE_SRC,
  PWA_ICON_VERSION,
} from "@/lib/pwa/brand-assets";

const pwaIcon192 = NEWS_BRAND_ICON_SRC;
const pwaIcon512 = NEWS_BRAND_ICON_512_SRC;
const pwaIconMaskable512 = NEWS_BRAND_MASKABLE_SRC;
const shortcutIcons = [
  { src: pwaIcon192, sizes: "192x192", type: "image/png" },
];

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CGent",
    short_name: "CGent",
    description:
      "Không gian tri thức kỹ thuật, Topics, Lessons và RSS Reader tại CGent.",
    id: "/",
    start_url: "/news",
    display: "standalone",
    // Deep obsidian dark OS launch splash (#07080C) paired with #ffffff app status-bar chrome once loaded
    background_color: BRAND_TOKENS.splashBg,
    theme_color: BRAND_TOKENS.surfaceLight,
    orientation: "portrait",
    scope: "/",
    lang: "en",
    // Transparent circular #07080C CGent emblem PNGs for `any` paired with full-bleed #07080C safe-zoned maskable asset
    icons: [
      {
        src: pwaIcon192,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: pwaIcon512,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: pwaIconMaskable512,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    categories: ["news", "productivity", "education", "technology"],
    screenshots: [
      {
        src: `/og-image.png?v=${PWA_ICON_VERSION}`,
        sizes: "1200x630",
        type: "image/png",
        form_factor: "wide",
        label: "CGent Workspace",
      },
    ],
    shortcuts: [
      {
        name: "Topics",
        short_name: "Topics",
        description: "Explore learning topics and lessons",
        url: "/",
        icons: shortcutIcons,
      },
      {
        name: "News",
        short_name: "News",
        description: "Open private news inbox",
        url: "/news",
        icons: shortcutIcons,
      },
      {
        name: "RSS Sources",
        short_name: "Sources",
        description: "Manage RSS & Atom news sources",
        url: "/news/sources",
        icons: shortcutIcons,
      },
    ],
    related_applications: [],
    prefer_related_applications: false,
    // Android PWA Share Target — receives URLs shared from Chrome/YouTube/TikTok.
    // POST so public/sw.js can answer it offline-fast and keep the ingest request alive after the window closes;
    // app/(news)/share/quick/route.ts redirects to the GET /share page when the service worker is not running yet.
    share_target: {
      action: SHARE_QUICK_PATH,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        url: "url",
        title: "title",
        text: "text",
      },
    },
  };
}
