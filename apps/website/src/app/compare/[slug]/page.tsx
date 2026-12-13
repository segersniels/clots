import { Character } from "@/components/clot-character";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Faq } from "@/components/faq";
import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { COMPARISONS, getComparison } from "@/lib/comparisons";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD, CARD_TITLE, LINK_CARD, SUB_HEADING } from "@/lib/styles";

/** Generates one static HTML page per competitor comparison. */
export function generateStaticParams() {
  return COMPARISONS.map((item) => ({ slug: item.slug }));
}

/** Builds per-comparison SEO metadata. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const item = getComparison(slug);

  if (!item) {
    return {};
  }

  return buildPageMetadata({
    title: item.title,
    description: item.description,
    path: `/compare/${item.slug}`,
    keywords: item.keywords,
  });
}

export default async function ComparisonDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const item = getComparison(slug);

  if (!item) {
    notFound();
  }

  const others = COMPARISONS.filter((candidate) => candidate.slug !== item.slug);

  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Compare", path: "/compare" },
          { name: item.title, path: `/compare/${item.slug}` },
        ])}
      />
      <PageHeader
        back={{ href: "/compare", label: "All comparisons" }}
        eyebrow={item.title}
        title={item.headline}
        lead={item.tldr}
      >
        <div className="mb-5">
          <Character {...item.clot} size={64} />
        </div>
      </PageHeader>

      <section className="mt-14">
        <h2 className={SUB_HEADING}>Side by side</h2>
        <div className="mt-6 overflow-x-auto rounded-3xl bg-muted/60 px-7 py-3">
          <table className="w-full min-w-[560px] border-collapse text-left text-base leading-normal">
            <thead>
              <tr className="border-b">
                <th scope="col" className="w-[22%] py-4 pr-5 font-semibold">
                  <span className="sr-only">Area</span>
                </th>
                <th scope="col" className="w-[39%] py-4 pr-5 font-semibold">
                  Clots
                </th>
                <th scope="col" className="w-[39%] py-4 font-semibold">
                  {item.competitor}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {item.rows.map((row) => (
                <tr key={row.dimension}>
                  <th scope="row" className="py-4 pr-5 align-top font-semibold">
                    {row.dimension}
                  </th>
                  <td className="py-4 pr-5 align-top text-pretty text-muted-foreground">
                    {row.clots}
                  </td>
                  <td className="py-4 align-top text-pretty text-muted-foreground">{row.other}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[
          { name: "Clots", points: item.chooseClots },
          { name: item.competitor, points: item.chooseOther },
        ].map(({ name, points }) => (
          <div key={name} className={CARD}>
            <h2 className={CARD_TITLE}>Choose {name} when</h2>
            <ul className="mt-4 space-y-3 text-base leading-normal text-pretty text-muted-foreground">
              {points.map((point) => (
                <li key={point} className="flex items-start gap-2.5">
                  <Check aria-hidden className="mt-1 size-4 shrink-0" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>Questions, answered</h2>
        <div className="mt-6">
          <Faq items={item.faq} />
        </div>
      </section>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>More comparisons</h2>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {others.map((other) => (
            <Link key={other.slug} href={`/compare/${other.slug}`} className={LINK_CARD}>
              <Character {...other.clot} size={40} />
              <span className={`mt-4 block ${CARD_TITLE}`}>{other.title}</span>
              <span className={`block ${BODY}`}>{other.headline}</span>
            </Link>
          ))}
        </div>
      </section>

      <PageCta />
    </main>
  );
}
