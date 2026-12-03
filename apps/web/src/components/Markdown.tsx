import { CHIP_MARK, prepareReferences, type KnownNames } from "@clots/client-runtime";
import { BOT_FILES_PATH, type BotId, type BotSummary } from "@clots/contracts";
import type { ComponentProps } from "react";
import { Streamdown, useIsCodeFenceIncomplete, type ExtraProps } from "streamdown";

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

/** Undoes the percent encoding that the markdown parser gives a path, such as `%20` for a space. A broken escape keeps the path as written. */
const decodePath = (path: string) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** Matches the files that the thread plays as a video instead of showing them as a picture. */
const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;

/**
 * Shows an image or a video that a bot embeds with markdown image syntax. A bot gives a file on its
 * host by its absolute path, so the server serves it, also to a phone.
 */
function MarkdownMedia({ botId, src, alt }: { botId: BotId; src: string; alt: string }) {
  const path = decodePath(src.replace(/^file:\/\//, ""));
  const onHost = path.startsWith("/") && !path.startsWith("//");
  const url = onHost
    ? `${servers.originOf(botId)}${BOT_FILES_PATH}/${botId}?path=${encodeURIComponent(path)}`
    : src;

  if (!VIDEO_FILE.test(path)) {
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

  return (
    <Streamdown
      controls={false}
      components={showsMedia ? { code: ChipOrCode, img } : { code: ChipOrCode }}
    >
      {markdown}
    </Streamdown>
  );
}
