import { Character } from "@/components/clot-character";
import Link from "next/link";

import { REPOSITORY_URL } from "@/lib/site";

/** Column links shown in the shared footer so crawlers and visitors can reach every section. */
const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "All features" },
      { href: "/features/browser", label: "Live bot browser" },
      { href: "/features/routines", label: "Routines and always-on" },
      { href: "/features/teamwork", label: "Teamwork and PR reviews" },
      { href: "/features/claude-code", label: "Claude Code native" },
      { href: "/templates", label: "Bot templates" },
    ],
  },
  {
    title: "Docs",
    links: [
      { href: "/docs/getting-started", label: "Getting started" },
      { href: "/docs/desktop", label: "Desktop app" },
      { href: "/docs/install", label: "Running a server" },
      { href: "/docs/remote-access", label: "Remote access" },
      { href: "/docs/config", label: "Configuration" },
      { href: "/docs/architecture", label: "Architecture" },
    ],
  },
  {
    title: "Compare",
    links: [
      { href: "/compare", label: "All comparisons" },
      { href: "/compare/grok-bot", label: "Clots vs Grok Bot" },
      { href: "/compare/openai-dots", label: "Clots vs OpenAI Dots" },
      { href: "/compare/meta-muse", label: "Clots vs Meta Muse" },
      { href: "/compare/openclaw", label: "Clots vs OpenClaw" },
      { href: "/compare/hermes", label: "Clots vs Hermes Agent" },
    ],
  },
  {
    title: "Project",
    links: [
      { href: REPOSITORY_URL, label: "GitHub", external: true },
      { href: `${REPOSITORY_URL}/releases`, label: "Releases", external: true },
      { href: "/docs/contributing", label: "Contributing" },
      { href: "/privacy", label: "Privacy policy" },
      { href: "/llms.txt", label: "llms.txt" },
    ],
  },
];

/** Renders the global footer with structured internal links and the Open Source Alternatives badge. */
export function SiteFooter() {
  return (
    <footer>
      <div className="mx-auto max-w-[1040px] px-5 py-14">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]">
          <div className="col-span-2 md:col-span-1">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full text-[15px] font-semibold tracking-[-0.02em] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
            >
              <Character shape="drop" color="blue" mood="idle" size={24} />
              <span>clots</span>
            </Link>
            <p className="mt-3 max-w-[16rem] text-sm leading-relaxed text-pretty text-muted-foreground">
              Always-on Claude Code bots on your own machine. Free and open source under MIT.
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm font-medium">{column.title}</h2>
              <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
                {column.links.map((link) => (
                  <li key={link.href}>
                    {"external" in link && link.external ? (
                      <a
                        href={link.href}
                        className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention"
                      >
                        {link.label}
                      </a>
                    ) : (
                      <Link
                        href={link.href}
                        className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention"
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 text-[13px] text-muted-foreground sm:flex-row sm:items-center">
          <p>No hosted service, no accounts, no API keys. Uses your Claude subscription.</p>
          {/* The directory lists clots for free only while this badge links back to it. */}
          <a
            href="https://www.opensourcealternatives.to"
            className="opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
          >
            <img
              src="https://www.opensourcealternatives.to/badge-osa.svg"
              alt="As seen on Open Source Alternatives"
              width={216}
              height={16}
            />
          </a>
        </div>
      </div>
    </footer>
  );
}
