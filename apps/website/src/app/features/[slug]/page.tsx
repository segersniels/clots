import { Character } from "@/components/clot-character";
import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Faq } from "@/components/faq";
import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { FEATURES, getFeature } from "@/lib/features";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { ARROW_LINK, BODY, CARD, CARD_TITLE, LINK_CARD, SUB_HEADING } from "@/lib/styles";

/** Generates one static HTML page per feature deep dive. */
export function generateStaticParams() {
  return FEATURES.map((feature) => ({ slug: feature.slug }));
}

/** Builds per-feature SEO metadata. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const feature = getFeature(slug);

  if (!feature) {
    return {};
  }

  return buildPageMetadata({
    title: feature.title,
    description: feature.description,
    path: `/features/${feature.slug}`,
    keywords: feature.keywords,
  });
}

export default async function FeatureDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const feature = getFeature(slug);

  if (!feature) {
    notFound();
  }

  const related = FEATURES.filter((item) => item.slug !== feature.slug);

  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Features", path: "/features" },
          { name: feature.title, path: `/features/${feature.slug}` },
        ])}
      />
      <PageHeader
        back={{ href: "/features", label: "All features" }}
        eyebrow={feature.title}
        title={feature.headline}
        lead={feature.summary}
      >
        <div className="mb-5">
          <Character {...feature.clot} size={64} />
        </div>
      </PageHeader>

      <div className="mt-14 grid gap-3">
        {feature.sections.map((section) => (
          <section key={section.title} className={`${CARD} gap-x-12 md:grid md:grid-cols-2`}>
            <div>
              <h2 className={CARD_TITLE}>{section.title}</h2>
              <p className={BODY}>{section.body}</p>
            </div>
            <ul className="list-disc space-y-2 pl-5 text-base leading-normal text-pretty text-muted-foreground marker:text-muted-foreground/60 max-md:mt-4">
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
        {feature.docLinks.map((link) => (
          <Link key={link.href} href={link.href} className={ARROW_LINK}>
            {link.label}
            <ArrowRight className="size-[15px]" />
          </Link>
        ))}
      </div>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>Questions, answered</h2>
        <div className="mt-6">
          <Faq items={feature.faq} />
        </div>
      </section>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>More features</h2>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {related.map((item) => (
            <Link key={item.slug} href={`/features/${item.slug}`} className={LINK_CARD}>
              <Character {...item.clot} size={40} />
              <span className={`mt-4 block ${CARD_TITLE}`}>{item.navTitle}</span>
            </Link>
          ))}
        </div>
      </section>

      <PageCta />
    </main>
  );
}
