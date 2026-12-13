import type { Metadata } from "next";

import intro from "../../../../docs/assets/intro-light.png";

/** Gives the address that search engines index. The bare clots.app domain redirects here. */
export const SITE_URL = "https://www.clots.app";

/** Links to the public GitHub repository. */
export const REPOSITORY_URL = "https://github.com/segersniels/clots";

/** Links to the downloadable binaries of the latest GitHub release. */
export const RELEASE_URL = "https://github.com/segersniels/clots/releases/latest/download";

/** Default metadata copy shared by the homepage and fallback social cards. */
export const DEFAULT_TITLE = "clots · Always-on Claude Code bots";

/** Default meta description for the root site. */
export const DEFAULT_DESCRIPTION =
  "Run always-on Claude Code bots on your own machine with your Claude subscription. Each bot has its own instructions, memory, browser and routines, and keeps working while you are away. Free and open source.";

/** Shared Open Graph preview image for pages without a custom social card. */
export const DEFAULT_OG_IMAGE = {
  url: intro.src,
  width: intro.width,
  height: intro.height,
  alt: "The clots app with a bot at work",
};

/** Top-level navigation links shown in the site header. */
export const NAV_LINKS = [
  { href: "/features", label: "Features" },
  { href: "/templates", label: "Templates" },
  { href: "/docs", label: "Docs" },
  { href: "/compare", label: "Compare" },
] as const;

/** Builds consistent Next.js page metadata with canonical URL, Open Graph, and Twitter cards. */
export function buildPageMetadata({
  title,
  description,
  path,
  keywords,
  type = "website",
}: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  type?: "website" | "article";
}): Metadata {
  const fullTitle = `${title} · clots`;

  return {
    title,
    description,
    keywords,
    alternates: { canonical: path },
    openGraph: {
      type,
      url: path,
      siteName: "clots",
      title: fullTitle,
      description,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [DEFAULT_OG_IMAGE.url],
    },
  };
}

/** Builds BreadcrumbList JSON-LD so search engines understand the site hierarchy. */
export function buildBreadcrumbJsonLd(items: ReadonlyArray<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.path === "/" ? SITE_URL : `${SITE_URL}${item.path}`,
    })),
  };
}

/** Builds FAQPage JSON-LD from question-and-answer pairs for rich results and AI answers. */
export function buildFaqJsonLd(items: ReadonlyArray<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}
