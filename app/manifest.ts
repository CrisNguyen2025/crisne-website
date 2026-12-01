import type { MetadataRoute } from "next";
import { SHARE_QUICK_PATH } from "@/lib/news/paths";

const PWA_ICON_VERSION = "3";
const pwaIcon192 = `/pwa-icon-192.png?v=${PWA_ICON_VERSION}`;
const pwaIcon512 = `/pwa-icon-512.png?v=${PWA_ICON_VERSION}`;
const pwaIconMaskable512 = `/pwa-icon-maskable-512.png?v=${PWA_ICON_VERSION}`;
const shortcutIcons = [
  { src: pwaIcon192, sizes: "192x192", type: "image/png" },
];

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cris Nguyen — Frontend Developer Portfolio",
    short_name: "Crisne News",
    description:
      "Portfolio of Cris Nguyen featuring scalable, high-performance web solutions built with React, Next.js, and TypeScript for SaaS products, enterprise CMS, CRM, HRM, and booking systems.",
    id: "/",
    start_url: "/news",
    display: "standalone",
    // Pure white splash & chrome to match the Facebook-style blue-on-white circular emblem
    background_color: "#ffffff",
    theme_color: "#ffffff",
    orientation: "portrait",
    scope: "/",
    lang: "en",
    // Transparent circular #0866FF emblem PNGs for `any` (prevents Android/HyperOS gray squircle border)
    // paired with a full-bleed #0866FF safe-zoned maskable asset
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
    categories: ["portfolio", "developer", "technology"],
    screenshots: [
      {
        src: "/og-image.png",
        sizes: "1200x630",
        type: "image/png",
        form_factor: "wide",
        label: "Cris Nguyen Portfolio Homepage",
      },
    ],
    shortcuts: [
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
      {
        name: "View Projects",
        short_name: "Projects",
        description: "View my portfolio projects",
        url: "/#projects",
        icons: shortcutIcons,
      },
      {
        name: "Contact Me",
        short_name: "Contact",
        description: "Get in touch with me",
        url: "/#contact",
        icons: shortcutIcons,
      },
      {
        name: "Download CV",
        short_name: "CV",
        description: "Download my resume",
        url: "/cris-nguyen-cv.pdf",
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
