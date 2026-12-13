import type { Metadata } from "next";
import localFont from "next/font/local";

import { JsonLd } from "@/components/json-ld";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE, DEFAULT_TITLE, SITE_URL } from "@/lib/site";

import icon from "../../../web/public/icon.svg";
import "./globals.css";

/** Allo by Josh Puckett (SIL Open Font License), preloaded so the page does not flash a fallback font. */
const allo = localFont({
  src: "../../node_modules/allo-font/fonts/webfonts/AlloVariable.woff2",
  weight: "100 900",
  style: "normal",
  display: "block",
  variable: "--font-allo",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s · clots",
  },
  description: DEFAULT_DESCRIPTION,
  keywords: [
    "Claude Code bots",
    "Claude Code",
    "Claude subscription",
    "always-on AI bots",
    "Grok Bot for Claude Code",
    "AI agents",
    "Claude Agent SDK",
    "open source",
  ],
  alternates: { canonical: "/" },
  icons: { icon: icon.src },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "clots",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE.url],
  },
};

/** Tells search engines that the site represents a free macOS and Linux developer application. */
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "clots",
  description: DEFAULT_DESCRIPTION,
  url: SITE_URL,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "macOS, Linux",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={allo.variable}>
      <body className="flex min-h-dvh flex-col">
        <JsonLd data={STRUCTURED_DATA} />
        <SiteHeader />
        <div className="flex-1">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
