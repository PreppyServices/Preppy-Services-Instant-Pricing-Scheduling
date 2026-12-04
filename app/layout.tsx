// app/layout.tsx

import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { headers } from "next/headers";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { LanguageProvider } from "../components/LanguageProvider";
import SiteHeader from "../components/SiteHeader";
import { businessJsonLdJson } from "../lib/businessSchema";
import { GOOGLE_ADS_GTAG_INIT, GOOGLE_ADS_GTAG_SRC } from "../lib/googleAds";
import { LANG_HEADER, parsePublicLang } from "../lib/publicLang";

// Self-hosted. next/font/google crashes on Google's current CSS, which includes
// extension-less font kit URLs. These are the Latin variable files for the
// same Cormorant Garamond face, weights 300 through 600.
const cormorant = localFont({
  src: [
    { path: "./fonts/CormorantGaramond-latin.woff2", weight: "300 600", style: "normal" },
    { path: "./fonts/CormorantGaramond-latin-italic.woff2", weight: "300 600", style: "italic" },
  ],
  display: "swap",
  variable: "--font-cormorant",
  adjustFontFallback: false,
});

const SITE_URL = "https://quote.preppyservices.com";
const SITE_TITLE = "Miami balcony glass price by unit | Preppy Services";
const SITE_DESC =
  "Enter your building and unit to see your Miami balcony glass price. New balcony clients get 20% off the first service through December 31.";
const OG_IMAGE = `${SITE_URL}/og/building-picker.png`;
const OG_ALT = "Preppy Services building picker. Pick your building, see your price.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · Preppy Services",
  },
  description: SITE_DESC,
  applicationName: "Preppy Services",
  keywords: [
    "Miami balcony glass cleaning",
    "balcony glass",
    "high rise window cleaning",
    "condominium concierge",
  ],
  openGraph: {
    type: "website",
    siteName: "Preppy Services",
    title: SITE_TITLE,
    description: SITE_DESC,
    url: SITE_URL,
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: OG_ALT,
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESC,
    images: [OG_IMAGE],
  },
  robots: { index: true, follow: true },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/brand/icon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/brand/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#102542",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const headerList = await headers();
  const lang = parsePublicLang(headerList.get(LANG_HEADER)) ?? "en";
  return (
    <html lang={lang} className={cormorant.variable}>
      <head>
        <link
          rel="alternate"
          href="https://quote.preppyservices.com/llms.txt"
          type="text/plain"
          title="llms.txt"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: businessJsonLdJson() }}
        />
      </head>
      <body>
        <LanguageProvider initialLang={lang}>
          <SiteHeader />
          {children}
        </LanguageProvider>
        <Analytics />
        <Script src={GOOGLE_ADS_GTAG_SRC} strategy="afterInteractive" />
        <Script id="google-ads-gtag" strategy="afterInteractive">
          {GOOGLE_ADS_GTAG_INIT}
        </Script>
      </body>
    </html>
  );
}