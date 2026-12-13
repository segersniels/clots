import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { JsonLd } from "@/components/json-ld";
import { MarkdownView } from "@/components/markdown-view";
import { PageCta } from "@/components/page-cta";
import { DOC_ENTRIES, DOC_GROUPS, getAdjacentDocs, getDocEntry, loadDoc } from "@/lib/docs";
import { buildBreadcrumbJsonLd, buildPageMetadata, REPOSITORY_URL, SITE_URL } from "@/lib/site";
import { ARROW_LINK, BIG_HEADING, CARD_TITLE, LEAD, LINK_CARD } from "@/lib/styles";
import { cn } from "@/lib/utils";

/** Generates one static HTML page per Markdown guide in `docs/`. */
export function generateStaticParams() {
  return DOC_ENTRIES.map((entry) => ({ slug: entry.slug }));
}

/** Builds per-page SEO metadata for a documentation route. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = getDocEntry(slug);

  if (!entry) {
    return {};
  }

  return buildPageMetadata({
    title: `${entry.title} · Docs`,
    description: entry.description,
    path: `/docs/${entry.slug}`,
    keywords: entry.keywords,
    type: "article",
  });
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const loaded = loadDoc(slug);

  if (!loaded) {
    notFound();
  }

  const { entry, parsed } = loaded;
  const { previous, next } = getAdjacentDocs(slug);
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: entry.title,
    description: entry.description,
    url: `${SITE_URL}/docs/${entry.slug}`,
    author: { "@type": "Person", name: "Niels Segers" },
    publisher: { "@type": "Organization", name: "clots", url: SITE_URL },
  };

  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Docs", path: "/docs" },
          { name: entry.title, path: `/docs/${entry.slug}` },
        ])}
      />
      <JsonLd data={articleJsonLd} />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[200px_minmax(0,1fr)_180px]">
        <nav aria-label="Documentation" className="hidden lg:block">
          <div className="sticky top-20 space-y-6">
            {DOC_GROUPS.map((group) => (
              <div key={group}>
                <p className="px-3 text-sm font-medium">{group}</p>
                <ul className="mt-2 space-y-0.5 text-sm">
                  {DOC_ENTRIES.filter((doc) => doc.group === group).map((doc) => (
                    <li key={doc.slug}>
                      <Link
                        href={`/docs/${doc.slug}`}
                        aria-current={doc.slug === entry.slug ? "page" : undefined}
                        className={cn(
                          "block rounded-xl px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention",
                          doc.slug === entry.slug
                            ? "bg-muted font-medium text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {doc.shortTitle}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <article className="min-w-0">
          {/* A narrow screen has no sidebar, so the guides are a row of links above the title. */}
          <nav aria-label="Documentation" className="-mx-3 mb-8 flex flex-wrap gap-0.5 lg:hidden">
            {DOC_ENTRIES.map((doc) => (
              <Link
                key={doc.slug}
                href={`/docs/${doc.slug}`}
                aria-current={doc.slug === entry.slug ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention",
                  doc.slug === entry.slug
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {doc.shortTitle}
              </Link>
            ))}
          </nav>

          <header>
            <h1 className={BIG_HEADING}>{parsed.title || entry.title}</h1>
            <p className={LEAD}>{entry.description}</p>
          </header>

          <div className="mt-8">
            <MarkdownView blocks={parsed.blocks} />
          </div>

          <a
            href={`${REPOSITORY_URL}/blob/main/docs/${entry.file}`}
            className={`mt-12 ${ARROW_LINK}`}
          >
            Edit this page on GitHub
            <ArrowUpRight className="size-[15px]" />
          </a>

          <nav
            aria-label="Next and previous guide"
            className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {previous && (
              <Link href={`/docs/${previous.slug}`} className={LINK_CARD}>
                <span className="text-sm text-muted-foreground">Previous</span>
                <span className={`mt-1 block ${CARD_TITLE}`}>{previous.title}</span>
              </Link>
            )}
            {next && (
              <Link
                href={`/docs/${next.slug}`}
                className={cn(LINK_CARD, "sm:col-start-2 sm:text-right")}
              >
                <span className="text-sm text-muted-foreground">Next</span>
                <span className={`mt-1 block ${CARD_TITLE}`}>{next.title}</span>
              </Link>
            )}
          </nav>

          <PageCta secondaryHref="/templates" secondaryLabel="See ready-made bot templates" />
        </article>

        <nav aria-label="On this page" className="hidden lg:block">
          {parsed.headings.length > 0 && (
            <div className="sticky top-20">
              <p className="text-sm font-medium">On this page</p>
              <ul className="mt-3 space-y-2 text-[13px]">
                {parsed.headings.map((heading) => (
                  <li key={heading.id} className={cn(heading.level === 3 && "pl-3")}>
                    <a
                      href={`#${heading.id}`}
                      className="block rounded-sm leading-snug text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention"
                    >
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </nav>
      </div>
    </main>
  );
}
