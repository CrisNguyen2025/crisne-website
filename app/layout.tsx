import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { Inter, JetBrains_Mono, Fraunces, IBM_Plex_Serif, Newsreader } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { JsonLd } from "@/components/json-ld";
import { WebVitals } from "@/components/web-vitals";
import { SkipLink } from "@/components/skip-link";
import {
  GoogleTagManager,
  ScrollTracker,
  PageTimer,
} from "@/components/analytics";
import { GA_ID } from "@/lib/analytics";
import { SiteChatbot } from "@/components/site-chatbot";
import { GlobalSearchPalette } from "@/components/search/GlobalSearchPalette";
import { RoadmapWebMcpRegistrar } from "@/components/roadmap/RoadmapWebMcpRegistrar";
import { PwaServiceWorkerRegistrar } from "@/components/news/PwaServiceWorkerRegistrar";
import { PwaWelcomeSplash } from "@/components/pwa/PwaWelcomeSplash";
import { ToastProvider } from "@/components/ui/toast";
import { RouteTopLoader } from "@/components/ui/route-top-loader";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import "./styles/globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
  preload: true,
  fallback: ["system-ui", "arial"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  preload: true,
  fallback: ["ui-monospace", "monospace"],
});

const fraunces = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
  preload: true,
  fallback: ["Georgia", "serif"],
  axes: ["SOFT", "WONK"],
  style: ["normal", "italic"],
  weight: "variable",
});

// Railway theme headings only (app/styles/railway-theme.css); not preloaded, the browser
// fetches it only when a heading in that theme renders
const ibmPlexSerif = IBM_Plex_Serif({
  variable: "--font-plex-serif",
  subsets: ["latin", "vietnamese"],
  display: "swap",
  preload: false,
  fallback: ["Georgia", "serif"],
  weight: ["400", "500"],
});

const newsreader = Newsreader({
  variable: "--font-welcome-serif",
  subsets: ["latin", "vietnamese"],
  display: "swap",
  preload: false,
  fallback: ["Georgia", "serif"],
  style: ["normal", "italic"],
  weight: ["500"],
});

const SITE_URL = "https://crisne.blog";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android Chrome: the keyboard shrinks the page itself instead of sliding over it and
  // scrolling the focused field into view, so full-height panels (Abot) don't bounce on focus.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#050505" },
  ],
};

export const metadata: Metadata = {
  verification: {
    google:
      "google-site-verification=OMKBg-dLxNUwnKB8y8snJzMlTOr6pr5SrO6zosQ53xM",
  },
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Cris Nguyen — Frontend Developer",
    template: "%s | Cris Nguyen",
  },
  description:
    "Cris Nguyen builds scalable, high-performance web solutions with React, Next.js, and TypeScript for SaaS products, enterprise CMS, CRM, HRM, and booking systems.",
  keywords: [
    "Cris Nguyen",
    "Frontend Developer",
    "React Developer",
    "Next.js Developer",
    "TypeScript",
    "SaaS Development",
    "CMS Development",
    "CRM Development",
    "HRM Development",
    "Booking Systems",
    "Enterprise Web Applications",
    "Portfolio",
    "Web Developer",
    "UI/UX",
    "JavaScript",
    "Ho Chi Minh City",
  ],
  authors: [{ name: "Cris Nguyen", url: SITE_URL }],
  creator: "Cris Nguyen",
  publisher: "Cris Nguyen",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    apple: [{ url: "/apple-icon.png?v=2", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: "Cris Nguyen",
    title: "Cris Nguyen — Frontend Developer",
    description:
      "Scalable, high-performance web solutions built with React, Next.js, and TypeScript for SaaS products, enterprise CMS, CRM, HRM, and booking systems.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Cris Nguyen — Frontend Developer Portfolio",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Cris Nguyen — Frontend Developer",
    description:
      "Building scalable SaaS, CMS, CRM, HRM, and booking systems with React, Next.js, and TypeScript.",
    images: ["/og-image.png"],
    creator: "@crisne",
  },
  alternates: {
    canonical: SITE_URL,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-design="apple"
      className={`${inter.variable} ${jetbrainsMono.variable} ${fraunces.variable} ${ibmPlexSerif.variable} ${newsreader.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Performance: Preconnect to external domains */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        <link rel="preconnect" href="https://consent.cookiebot.com" />
        <link rel="dns-prefetch" href="https://consent.cookiebot.com" />
      </head>
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <Suspense fallback={null}>
          <RouteTopLoader />
        </Suspense>
        <SkipLink />
        <WebVitals />
        <JsonLd schemas={["website"]} />
        <ScrollTracker />
        <PageTimer />
        <GoogleTagManager />
        <ThemeProvider>
          <TooltipProvider>
            <ToastProvider>
              <NuqsAdapter>{children}</NuqsAdapter>
              <SiteChatbot />
              <Suspense fallback={null}>
                <GlobalSearchPalette />
              </Suspense>
              <RoadmapWebMcpRegistrar />
              <PwaServiceWorkerRegistrar />
              <PwaWelcomeSplash />
            </ToastProvider>
          </TooltipProvider>
        </ThemeProvider>
        <Script id="theme-init" strategy="beforeInteractive">
          {`(function(){try{var t=window.localStorage.getItem("theme")||"light";var r=t==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):(t==="dark"?"dark":"light");var d=document.documentElement;d.classList.remove("light","dark");d.classList.add(r);d.style.colorScheme=r;}catch(e){}})();`}
        </Script>
        <Script id="pwa-welcome-init" strategy="beforeInteractive">
          {`(function(){try{var path=window.location.pathname;if(path==="/share"||path.indexOf("/share/")===0)return;var p=new URLSearchParams(window.location.search).get("welcome");var s=(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||window.navigator.standalone===true;var seen=false;try{seen=window.sessionStorage.getItem("crisne:welcome-seen")==="1";}catch(e){}if(p==="1"||(s&&!seen)){document.documentElement.dataset.pwaWelcome="pending";}}catch(e){}})();`}
        </Script>
        <Script
          id="Cookiebot"
          src="https://consent.cookiebot.com/uc.js"
          data-cbid="9b27ca4c-818b-4742-941f-4734fe840663"
          strategy="beforeInteractive"
        />
        <Script id="gtag-consent-default" strategy="beforeInteractive">
          {`window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('consent', 'default', {
              ad_storage: 'denied',
              ad_user_data: 'denied',
              ad_personalization: 'denied',
              analytics_storage: 'denied',
              wait_for_update: 500
            });`}
        </Script>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
          strategy="afterInteractive"
        />
        <Script id="ga4-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_ID}');`}
        </Script>
      </body>
    </html>
  );
}
