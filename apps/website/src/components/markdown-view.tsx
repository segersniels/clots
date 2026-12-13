import Link from "next/link";
import { Fragment } from "react";

import { isShortcut, Shortcut } from "@/components/shortcut";
import { resolveDocAsset } from "@/lib/doc-assets";
import type { InlineNode, MarkdownBlock } from "@/lib/markdown";
import { TEXT_LINK } from "@/lib/styles";
import { cn } from "@/lib/utils";

/** Renders parsed inline Markdown nodes (text, code, links, bold, italic). */
function InlineNodes({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        if (node.type === "text") {
          return <Fragment key={index}>{node.value}</Fragment>;
        }

        if (node.type === "code" && isShortcut(node.value)) {
          return <Shortcut key={index} keys={node.value} />;
        }

        if (node.type === "code") {
          return (
            <code
              key={index}
              className="rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[0.875em] text-foreground"
            >
              {node.value}
            </code>
          );
        }

        if (node.type === "strong") {
          return (
            <strong key={index} className="font-semibold text-foreground">
              <InlineNodes nodes={node.children} />
            </strong>
          );
        }

        if (node.type === "em") {
          return (
            <em key={index} className="italic">
              <InlineNodes nodes={node.children} />
            </em>
          );
        }

        const isInternal = node.href.startsWith("/") || node.href.startsWith("#");

        if (isInternal) {
          return (
            <Link key={index} href={node.href} className={TEXT_LINK}>
              <InlineNodes nodes={node.children} />
            </Link>
          );
        }

        return (
          <a key={index} href={node.href} className={TEXT_LINK}>
            <InlineNodes nodes={node.children} />
          </a>
        );
      })}
    </>
  );
}

/**
 * Renders a list of parsed Markdown blocks using the site's typography and surfaces. Compact text
 * sits inside a card under a page heading, so its own headings are one step smaller.
 */
export function MarkdownView({
  blocks,
  compact = false,
}: {
  blocks: MarkdownBlock[];
  compact?: boolean;
}) {
  return (
    <div className={cn(compact ? "space-y-3 [&_h2]:pt-4 [&_h2]:text-xl" : "space-y-5")}>
      {blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  );
}

/** Renders a single Markdown block node. */
function Block({ block }: { block: MarkdownBlock }) {
  if (block.type === "heading") {
    if (block.level === 2) {
      return (
        <h2
          id={block.id}
          className="scroll-mt-20 pt-8 text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance"
        >
          <InlineNodes nodes={block.children} />
        </h2>
      );
    }

    if (block.level === 3) {
      return (
        <h3
          id={block.id}
          className="scroll-mt-20 pt-3 text-lg leading-[1.3] font-semibold tracking-[-0.01em]"
        >
          <InlineNodes nodes={block.children} />
        </h3>
      );
    }

    return (
      <h4
        id={block.id}
        className="scroll-mt-20 pt-2 text-base font-semibold tracking-[-0.01em] text-foreground"
      >
        <InlineNodes nodes={block.children} />
      </h4>
    );
  }

  if (block.type === "paragraph") {
    return (
      <p className="text-base leading-[1.6] text-pretty text-muted-foreground">
        <InlineNodes nodes={block.children} />
      </p>
    );
  }

  if (block.type === "code") {
    return (
      <pre className="overflow-x-auto rounded-[18px] bg-muted/60 px-5 py-4 font-mono text-sm leading-[1.6]">
        <code>{block.value}</code>
      </pre>
    );
  }

  if (block.type === "callout") {
    const label = block.kind.charAt(0).toUpperCase() + block.kind.slice(1);

    return (
      <aside className="rounded-[18px] bg-muted/60 px-5 py-4">
        <p className="mb-1.5 text-sm font-semibold">{label}</p>
        <MarkdownView blocks={block.blocks} compact />
      </aside>
    );
  }

  if (block.type === "blockquote") {
    return (
      <blockquote className="border-l-2 border-border pl-4">
        <MarkdownView blocks={block.blocks} compact />
      </blockquote>
    );
  }

  if (block.type === "list") {
    const ListTag = block.ordered ? "ol" : "ul";

    return (
      <ListTag
        className={cn(
          "space-y-2.5 pl-6 text-base leading-[1.6] text-muted-foreground",
          block.ordered ? "list-decimal" : "list-disc",
        )}
      >
        {block.items.map((itemBlocks, itemIndex) => (
          <li key={itemIndex} className="space-y-3 pl-1 marker:text-muted-foreground/70">
            <MarkdownView blocks={itemBlocks} compact />
          </li>
        ))}
      </ListTag>
    );
  }

  if (block.type === "table") {
    return (
      <div className="overflow-x-auto rounded-[18px] bg-muted/60 px-5 py-1">
        <table className="w-full border-collapse text-left text-[15px] leading-normal">
          <thead>
            <tr className="border-b">
              {block.headers.map((cell, cellIndex) => (
                <th key={cellIndex} scope="col" className="py-3 pr-4 font-semibold">
                  <InlineNodes nodes={cell} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="py-3 pr-4 align-top text-muted-foreground">
                    <InlineNodes nodes={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (block.type === "picture") {
    const light = resolveDocAsset(block.lightSrc);
    const dark = block.darkSrc ? resolveDocAsset(block.darkSrc) : undefined;

    if (!light) {
      return null;
    }

    const maxWidthClass =
      block.width === "45%" ? "max-w-[440px]" : block.width === "70%" ? "max-w-[640px]" : "w-full";

    return (
      <figure className="my-2">
        <picture className={cn("block overflow-hidden rounded-3xl", maxWidthClass)}>
          {dark && <source media="(prefers-color-scheme: dark)" srcSet={dark.src} />}
          <img
            src={light.src}
            width={light.width}
            height={light.height}
            alt={block.alt}
            className="h-auto w-full"
          />
        </picture>
      </figure>
    );
  }

  return <hr />;
}
