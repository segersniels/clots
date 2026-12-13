import { JsonLd } from "@/components/json-ld";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { buildFaqJsonLd } from "@/lib/site";

/**
 * Renders questions and answers as an accordion, and tells search engines that they are an FAQ.
 * Closed answers stay in the page, so search engines and find in page still reach them.
 */
export function Faq({ items }: { items: ReadonlyArray<{ question: string; answer: string }> }) {
  return (
    <>
      <JsonLd data={buildFaqJsonLd(items)} />
      <Accordion multiple hiddenUntilFound defaultValue={[items[0]!.question]} className="gap-3">
        {items.map(({ question, answer }) => (
          <AccordionItem
            key={question}
            value={question}
            className="rounded-[18px] bg-muted/60 px-5 not-last:border-b-0 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-attention"
          >
            <AccordionTrigger className="min-h-[60px] items-center gap-4 border-0 py-0 text-[17px] font-semibold tracking-[-0.01em] hover:no-underline focus-visible:ring-0 focus-visible:after:content-none">
              {question}
            </AccordionTrigger>
            <AccordionContent className="-mt-1.5 pr-9 pb-5 text-base leading-normal text-pretty text-muted-foreground">
              {answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </>
  );
}
