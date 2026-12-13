import { Character } from "@/components/clot-character";
import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { FEATURES } from "@/lib/features";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD_TITLE, LINK_CARD } from "@/lib/styles";

export const metadata: Metadata = buildPageMetadata({
  title: "Features",
  description:
    "Explore what makes Clots different from plain Claude Code: persistent per-bot Chrome browsers with live takeover, scheduled routines, multi-bot teamwork, PR reviews, and native Claude subscription support.",
  path: "/features",
  keywords: [
    "Clots features",
    "always-on Claude Code",
    "Claude Code browser takeover",
    "Claude Code routines",
    "multi-bot Claude Code",
  ],
});

export default function FeaturesIndexPage() {
  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Features", path: "/features" },
        ])}
      />

      <PageHeader
        eyebrow="Features"
        title="What every Clots bot can do"
        lead="Clots keeps real Claude Code sessions running on your own machine. Each bot has its own browser, routines and teammates, and you connect from the desktop app over Tailscale (mobile app coming soon)."
      />

      <section className="mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FEATURES.map((feature) => (
          <Link key={feature.slug} href={`/features/${feature.slug}`} className={LINK_CARD}>
            <Character {...feature.clot} size={56} />
            <h2 className={`mt-4 ${CARD_TITLE}`}>{feature.navTitle}</h2>
            <p className={BODY}>{feature.summary}</p>
          </Link>
        ))}
      </section>

      <PageCta />
    </main>
  );
}
