import Link from "next/link";

import { Character } from "@/components/clot-character";
import { DownloadActions } from "@/components/download-actions";
import { SUB_HEADING, TEXT_LINK } from "@/lib/styles";

/** Renders a reusable closing call-to-action card at the bottom of docs, templates, feature, and comparison pages. */
export function PageCta({
  title = "Try Clots on your own machine",
  description = "Free and open source under MIT. Runs on macOS and Linux using your existing Claude Code subscription.",
  secondaryHref = "/docs/getting-started",
  secondaryLabel = "Read getting started",
}: {
  title?: string;
  description?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}) {
  return (
    <section className="mt-20 rounded-3xl bg-muted/60 p-8 sm:p-10">
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between md:gap-10">
        <div className="max-w-[34rem]">
          <div className="flex items-center gap-3">
            <Character shape="tumble" color="red" mood="working" size={38} />
            <Character shape="bean" color="blue" mood="waiting" size={34} />
            <Character shape="grape" color="green" mood="idle" size={36} />
          </div>
          <h2 className={`mt-4 ${SUB_HEADING}`}>{title}</h2>
          <p className="mt-2 text-base leading-normal text-pretty text-muted-foreground">
            {description}{" "}
            <Link href={secondaryHref} className={TEXT_LINK}>
              {secondaryLabel}
            </Link>
            .
          </p>
        </div>

        <div className="shrink-0">
          <DownloadActions compact />
        </div>
      </div>
    </section>
  );
}
