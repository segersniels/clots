import { TEMPLATES } from "@clots/client-runtime/templates";
import type { MetadataRoute } from "next";

import { COMPARISONS } from "@/lib/comparisons";
import { DOC_ENTRIES } from "@/lib/docs";
import { FEATURES } from "@/lib/features";
import { SITE_URL } from "@/lib/site";

/** A static export can only write the sitemap at build time. */
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  const entries: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/features`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    ...FEATURES.map((feature) => ({
      url: `${SITE_URL}/features/${feature.slug}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.85,
    })),
    { url: `${SITE_URL}/templates`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    ...TEMPLATES.map((template) => ({
      url: `${SITE_URL}/templates/${template.id}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/compare`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    ...COMPARISONS.map((comparison) => ({
      url: `${SITE_URL}/compare/${comparison.slug}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.85,
    })),
    { url: `${SITE_URL}/docs`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    ...DOC_ENTRIES.map((doc) => ({
      url: `${SITE_URL}/docs/${doc.slug}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/privacy`, lastModified, changeFrequency: "yearly", priority: 0.3 },
  ];

  return entries;
}
