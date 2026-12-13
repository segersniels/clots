import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { DOC_ENTRIES, DOC_GROUPS } from "@/lib/docs";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD_TITLE, LINK_CARD, SUB_HEADING } from "@/lib/styles";

export const metadata: Metadata = buildPageMetadata({
  title: "Documentation",
  description:
    "Guides for installing Clots on macOS or Linux, running an always-on Claude Code server over Tailscale, configuring bots, skills, routines, and architecture.",
  path: "/docs",
  keywords: [
    "Clots documentation",
    "Claude Code bots guide",
    "always-on Claude Code setup",
    "Tailscale Claude Code",
  ],
});

export default function DocsIndexPage() {
  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Docs", path: "/docs" },
        ])}
      />

      <PageHeader
        eyebrow="Documentation"
        title="Everything you need to run Clots"
        lead="Install the app on your Mac or Linux machine, set up a server that stays on, or read how bots, browsers, routines and skills work."
      />

      {DOC_GROUPS.map((group) => (
        <section key={group} className="mt-14">
          <h2 className={SUB_HEADING}>{group}</h2>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {DOC_ENTRIES.filter((doc) => doc.group === group).map((doc) => (
              <Link key={doc.slug} href={`/docs/${doc.slug}`} className={LINK_CARD}>
                <h3 className={CARD_TITLE}>{doc.title}</h3>
                <p className={BODY}>{doc.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <PageCta secondaryHref="/templates" secondaryLabel="Explore built-in bot templates" />
    </main>
  );
}
