"use client";

import { Character } from "@clots/character";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { GitHubIcon } from "@/components/download-actions";
import { NAV_LINKS, REPOSITORY_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

/** Renders the header of every page. It has no border, like every other surface of the site. */
export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1040px] items-center justify-between gap-4 px-5">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full text-[15px] font-semibold tracking-[-0.02em] transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
        >
          <Character shape="drop" color="blue" mood="idle" size={24} />
          {/* A phone has no room for the name and the GitHub link next to the four links. */}
          <span className="max-sm:sr-only">clots</span>
        </Link>

        <nav aria-label="Main" className="flex items-center sm:gap-2">
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);

            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention sm:px-3",
                  active
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {link.label}
              </Link>
            );
          })}
          <a
            href={REPOSITORY_URL}
            aria-label="Clots on GitHub"
            className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-1.5 max-sm:hidden text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-attention"
          >
            <GitHubIcon className="size-4" />
            <span>GitHub</span>
            <ArrowUpRight className="size-3" />
          </a>
        </nav>
      </div>
    </header>
  );
}
