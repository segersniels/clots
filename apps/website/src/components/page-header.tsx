import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { ARROW_LINK, BIG_HEADING, EYEBROW, LEAD } from "@/lib/styles";

/** Renders the top of a page: a link back to the parent page, a small line, the title and the lead text. */
export function PageHeader({
  back,
  eyebrow,
  title,
  lead,
  children,
}: {
  back?: { href: string; label: string };
  eyebrow: string;
  title: string;
  lead: string;
  children?: React.ReactNode;
}) {
  return (
    <header>
      {back && (
        <Link href={back.href} className={`${ARROW_LINK} mb-8`}>
          <ArrowLeft className="size-[15px]" />
          {back.label}
        </Link>
      )}
      {children}
      <p className={EYEBROW}>{eyebrow}</p>
      <h1 className={`mt-2 ${BIG_HEADING}`}>{title}</h1>
      <p className={LEAD}>{lead}</p>
    </header>
  );
}
