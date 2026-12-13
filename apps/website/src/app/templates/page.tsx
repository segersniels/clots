import { Character } from "@/components/clot-character";
import { STARTERS, TEMPLATES } from "@clots/client-runtime/templates";
import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { SkillChip } from "@/components/skill-chip";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD, CARD_TITLE, LEAD, LINK_CARD, SUB_HEADING, TEXT_LINK } from "@/lib/styles";

export const metadata: Metadata = buildPageMetadata({
  title: "Bot templates and examples",
  description:
    "Explore the seven ready-made Claude Code bot templates built into Clots: Bob, Engineer, Designer, Product manager, Marketing, Infrastructure and Ponytail, plus four routine starters.",
  path: "/templates",
  keywords: [
    "Claude Code bot templates",
    "Claude Code skills examples",
    "AI engineer bot",
    "Claude Code PR review bot",
    "AI morning briefing bot",
  ],
});

export default function TemplatesPage() {
  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Templates", path: "/templates" },
        ])}
      />

      <PageHeader
        eyebrow="Templates"
        title="Start with a working team of Claude bots"
        lead="Clots ships with seven bot templates. Each one has its own instructions and private Claude Code skills. Pick one in the New bot dialog, then edit anything to match your workflow."
      />

      <section className="mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TEMPLATES.map((template) => (
          <Link key={template.id} href={`/templates/${template.id}`} className={LINK_CARD}>
            <Character shape={template.shape} color={template.color} mood="idle" size={56} />
            <h2 className={`mt-4 ${CARD_TITLE}`}>{template.name}</h2>
            <p className={BODY}>{template.description}</p>
            {template.skills.length > 0 && (
              <ul className="mt-5 flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
                {template.skills.map((skill) => (
                  <li key={skill.name}>
                    <SkillChip name={skill.name} />
                  </li>
                ))}
              </ul>
            )}
          </Link>
        ))}
      </section>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>Or start from one sentence</h2>
        <p className={LEAD}>
          A blank bot offers these starter instructions. Pair one with a daily or weekly{" "}
          <Link href="/features/routines" className={TEXT_LINK}>
            routine
          </Link>
          .
        </p>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {STARTERS.map((starter) => (
            <div key={starter.label} className={CARD}>
              <h3 className={CARD_TITLE}>{starter.label}</h3>
              <p className={BODY}>“{starter.text}”</p>
            </div>
          ))}
        </div>
      </section>

      <PageCta
        title="Customize any template after you create it"
        description="Templates are plain Markdown instructions and private SKILL.md files stored on disk in ~/.clots/bots/. You and the bot can both edit them."
        secondaryHref="/docs/getting-started#bot-skills"
        secondaryLabel="Read how bot skills work"
      />
    </main>
  );
}
