import {
  botFileUrl,
  CHIP_MARK,
  prepareReferences,
  pullRequestsIn,
  readMediaSource,
  type KnownNames,
} from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import type { ComponentProps } from "react";
import {
  Streamdown,
  defaultComponents,
  defaultRemarkPlugins,
  useIsCodeFenceIncomplete,
  type ExtraProps,
} from "streamdown";

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

import { servers } from "../client.ts";
import { ImageAttachment } from "./MessageAttachments.tsx";
import { PullRequestLink } from "./PullRequestLink.tsx";
import { ReferenceChip } from "./ReferenceText.tsx";

/** The known skills and bots, so that the references in a message show as chips. */
interface References {
  readonly known: KnownNames;
  readonly bots: ReadonlyArray<BotSummary>;
}

function MarkdownCodeBlock({ code, language }: { code: string; language: string }) {
  // The closing fence has not arrived yet, so a copy would give half of the code.
  const incomplete = useIsCodeFenceIncomplete();
  const lines = useHighlightedCode(code, language);

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>{language || "text"}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} disabled={incomplete} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function MarkdownCode({
  node: _node,
  className,
  children,
  ...props
}: ComponentProps<"code"> & ExtraProps) {
  // Streamdown marks fenced code with `data-block`. Everything else is inline code.
  if (!("data-block" in props)) {
    return (
      <code className="rounded-sm bg-background/60 px-1 py-0.5 font-mono text-[0.9em]" {...props}>
        {children}
      </code>
    );
  }

  return (
    <MarkdownCodeBlock
      code={typeof children === "string" ? children : ""}
      language={/language-(\S+)/.exec(className ?? "")?.[1] ?? ""}
    />
  );
}

/** A node of the markdown tree, with only the fields that the image walk reads. */
interface MarkdownNode {
  readonly type: string;
  url?: string;
  readonly children?: ReadonlyArray<MarkdownNode>;
}

/** Gives each embedded image with a `file://` address its plain path. */
const stripFileScheme = (node: MarkdownNode) => {
  if (node.type === "image" && node.url !== undefined) {
    node.url = node.url.replace(/^file:\/\//, "");
  }

  node.children?.forEach(stripFileScheme);
};

/**
 * The markdown plugins of a message. Streamdown blocks a `file://` address before the image
 * component sees it, and a bot names a file on its host with or without that scheme.
 */
const REMARK_PLUGINS = [...Object.values(defaultRemarkPlugins), () => stripFileScheme];

/**
 * Shows an image or a video that a bot embeds with markdown image syntax. A bot gives a file on its
 * host by its absolute path, so the server serves it, also to a phone.
 */
function MarkdownMedia({ botId, src, alt }: { botId: BotId; src: string; alt: string }) {
  const { path, onHost, video } = readMediaSource(src);
  const url = onHost ? botFileUrl(servers.originOf(botId), botId, path) : src;

  if (!video) {
    return <ImageAttachment url={url} name={alt || path.split("/").at(-1) || "Image"} />;
  }

  // The start time makes a phone draw the first frame before the operator presses play.
  return (
    <video
      src={`${url}#t=0.001`}
      controls
      playsInline
      preload="metadata"
      aria-label={alt || undefined}
      className="h-56 w-auto max-w-full rounded-2xl border bg-muted"
    />
  );
}

/**
 * Renders a message as markdown, with each reference to a known skill or bot as a chip. A bot reply
 * also shows the images and videos that the bot embeds. A message that the operator `typed` keeps
 * each line break.
 */
export function Markdown({
  children,
  botId,
  references,
  typed = false,
  showsMedia = !typed,
}: {
  children: string;
  botId: BotId;
  references: References;
  typed?: boolean;
  /** Shows the images and videos that the message embeds. A message from another bot embeds them as a reply does. */
  showsMedia?: boolean;
}) {
  const { markdown, chips } = prepareReferences(children, references.known, typed);

  /** Draws the inline code that names a chip as that chip. All other code renders as code. */
  const ChipOrCode = (props: ComponentProps<"code"> & ExtraProps) => {
    const chip =
      typeof props.children === "string" && props.children.startsWith(CHIP_MARK)
        ? chips[Number(props.children.slice(1))]
        : undefined;

    if (chip === undefined) {
      return <MarkdownCode {...props} />;
    }

    const bot = references.bots.find(
      (candidate) => chip.kind === "bot" && candidate.name === chip.name,
    );

    return <ReferenceChip kind={chip.kind} name={chip.name} bot={bot} />;
  };

  const img = ({ src, alt }: ComponentProps<"img"> & ExtraProps) =>
    typeof src === "string" && <MarkdownMedia botId={botId} src={src} alt={alt ?? ""} />;

  /** Opens a link to a pull request in the review window. All other links open as before. */
  const a = (props: ComponentProps<"a"> & ExtraProps) => {
    const link = <defaultComponents.a {...props} />;
    const href = props.href ?? "";
    const [pullRef] = pullRequestsIn(href);
    if (pullRef === undefined) {
      return link;
    }

    return (
      <PullRequestLink botId={botId} pullRef={pullRef} url={href}>
        {link}
      </PullRequestLink>
    );
  };

  return (
    <Streamdown
      controls={false}
      remarkPlugins={REMARK_PLUGINS}
      components={showsMedia ? { code: ChipOrCode, img, a } : { code: ChipOrCode, a }}
    >
      {markdown}
    </Streamdown>
  );
}
