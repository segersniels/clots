import { Character } from "@/components/clot-character";
import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { COMPARISONS } from "@/lib/comparisons";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD_TITLE, LINK_CARD } from "@/lib/styles";

export const metadata: Metadata = buildPageMetadata({
  title: "Compare Clots with alternatives",
  description:
    "Honest, side-by-side comparisons of Clots against Grok Bot, OpenAI Dots, Meta Muse, OpenClaw, and Hermes Agent: models, subscriptions, privacy, browser takeover, and when to pick each tool.",
  path: "/compare",
  keywords: [
    "Grok Bot alternative",
    "OpenAI Dots alternative",
    "Meta Muse alternative",
    "OpenClaw alternative",
    "Hermes Agent alternative",
    "Claude Code bots comparison",
  ],
});

export default function CompareIndexPage() {
  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Compare", path: "/compare" },
        ])}
      />

      <PageHeader
        eyebrow="Comparisons"
        title="How Clots compares"
        lead="Clots runs Claude Code only, on your Claude subscription and your own machine, with no hosted accounts. Here is how that choice compares with other always-on bot tools."
      />

      <section className="mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COMPARISONS.map((item) => (
          <Link key={item.slug} href={`/compare/${item.slug}`} className={LINK_CARD}>
            <Character {...item.clot} size={56} />
            <h2 className={`mt-4 ${CARD_TITLE}`}>{item.title}</h2>
            <p className={BODY}>{item.tldr}</p>
          </Link>
        ))}
      </section>

      <PageCta secondaryHref="/features" secondaryLabel="Explore all Clots features" />
    </main>
  );
}
