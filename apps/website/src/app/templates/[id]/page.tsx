import { Character } from "@/components/clot-character";
import { TEMPLATES } from "@clots/client-runtime/templates";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { JsonLd } from "@/components/json-ld";
import { MarkdownView } from "@/components/markdown-view";
import { PageCta } from "@/components/page-cta";
import { PageHeader } from "@/components/page-header";
import { Shortcut } from "@/components/shortcut";
import { SkillChip } from "@/components/skill-chip";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { parseMarkdown } from "@/lib/markdown";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/site";
import { BODY, CARD, CARD_TITLE, LINK_CARD, SUB_HEADING } from "@/lib/styles";

/** Styles the text under the heading of a section. */
const BODY_COPY = "mt-3 text-base leading-normal text-pretty text-muted-foreground";

/** Styles a key or a path inside a sentence. */
const CODE = "rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[0.875em] text-foreground";

/** Generates one static HTML page per built-in bot template. */
export function generateStaticParams() {
  return TEMPLATES.map((template) => ({ id: template.id }));
}

/** Builds per-template SEO metadata from the shipped template definition. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const template = TEMPLATES.find((item) => item.id === id);

  if (!template) {
    return {};
  }

  return buildPageMetadata({
    title: `${template.name} bot template`,
    description: `${template.description} Ready-made Claude Code bot template built into Clots${template.skills.length > 0 ? ` with ${template.skills.length} bundled skills` : ""}.`,
    path: `/templates/${template.id}`,
    keywords: [
      `${template.name} Claude Code bot`,
      "Clots bot template",
      ...template.skills.map((skill) => `${skill.name} Claude Code skill`),
    ],
  });
}

export default async function TemplateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const template = TEMPLATES.find((item) => item.id === id);

  if (!template) {
    notFound();
  }

  const instructionsDoc = parseMarkdown(template.instructions);
  const otherTemplates = TEMPLATES.filter((item) => item.id !== template.id);

  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Templates", path: "/templates" },
          { name: template.name, path: `/templates/${template.id}` },
        ])}
      />

      <PageHeader
        back={{ href: "/templates", label: "All templates" }}
        eyebrow="Bot template"
        title={template.name}
        lead={template.description}
      >
        <div className="mb-5">
          <Character shape={template.shape} color={template.color} mood="working" size={64} />
        </div>
      </PageHeader>

      <section className="mt-14 max-w-[760px]">
        <h2 className={SUB_HEADING}>How to use this template</h2>
        <p className={BODY_COPY}>
          Open Clots and press <Shortcut keys="⌘N" />, or <Shortcut keys="Ctrl+N" /> on Linux. Click{" "}
          <strong className="font-semibold text-foreground">Templates</strong> in the top right of
          the dialog, and pick{" "}
          <strong className="font-semibold text-foreground">{template.name}</strong>. Clots creates
          the bot with the {template.skills.length > 0 ? "instructions and skills" : "instructions"}{" "}
          below, and you can edit everything in its details pane.
        </p>
      </section>

      {template.skills.length > 0 && (
        <section className="mt-14 max-w-[760px]">
          <h2 className={SUB_HEADING}>Skills</h2>
          <p className={BODY_COPY}>
            The bot keeps these skills in{" "}
            <code className={CODE}>~/.clots/bots/&lt;bot id&gt;/plugin/skills/</code>. Type{" "}
            <code className={CODE}>/</code> in the chat to start one, or let Claude load it when
            your request matches.
          </p>

          <Accordion multiple hiddenUntilFound className="mt-6 gap-3">
            {template.skills.map((skill) => (
              <AccordionItem
                key={skill.name}
                value={skill.name}
                className="rounded-[18px] bg-muted/60 px-5 not-last:border-b-0 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-attention"
              >
                <AccordionTrigger className="items-center gap-4 border-0 py-4 hover:no-underline focus-visible:ring-0 focus-visible:after:content-none">
                  <span>
                    <span className="block text-[17px]">
                      <SkillChip name={skill.name} />
                    </span>
                    <span className="mt-1.5 block text-base font-normal text-pretty text-muted-foreground">
                      {skill.description}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="pt-1 pb-5">
                  <MarkdownView blocks={parseMarkdown(skill.body).blocks} compact />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      )}

      <section className="mt-14 max-w-[760px]">
        <h2 className={SUB_HEADING}>Instructions</h2>
        <p className={BODY_COPY}>
          Clots appends these to Claude Code&apos;s system prompt for this bot.
        </p>
        <div className={`mt-6 ${CARD}`}>
          <MarkdownView blocks={instructionsDoc.blocks} compact />
        </div>
      </section>

      <section className="mt-20">
        <h2 className={SUB_HEADING}>More templates</h2>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {otherTemplates.map((item) => (
            <Link key={item.id} href={`/templates/${item.id}`} className={LINK_CARD}>
              <Character shape={item.shape} color={item.color} mood="idle" size={40} />
              <span className={`mt-4 block ${CARD_TITLE}`}>{item.name}</span>
              <span className={`block ${BODY}`}>{item.description}</span>
            </Link>
          ))}
        </div>
      </section>

      <PageCta secondaryHref="/docs/getting-started" secondaryLabel="Read getting started" />
    </main>
  );
}
