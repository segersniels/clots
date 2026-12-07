import {
  botFileUrl,
  CHIP_MARK,
  prepareReferences,
  isPullRequestPage,
  pullRequestChipOf,
  pullRequestsIn,
  readMediaSource,
  type KnownNames,
} from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import {
  InfoIcon,
  LightbulbIcon,
  MessageSquareWarningIcon,
  OctagonAlertIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import {
  Streamdown,
  defaultComponents,
  defaultRehypePlugins,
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
import { PullRequestChipLabel, ReferenceChip } from "./ReferenceText.tsx";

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

/** The look of each GitHub alert, such as `> [!WARNING]`, as GitHub shows it. */
const ALERTS = {
  note: {
    title: "Note",
    Icon: InfoIcon,
    color: "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400",
  },
  tip: { title: "Tip", Icon: LightbulbIcon, color: "border-success text-success" },
  important: {
    title: "Important",
    Icon: MessageSquareWarningIcon,
    color: "border-violet-600 text-violet-600 dark:border-violet-400 dark:text-violet-400",
  },
  warning: {
    title: "Warning",
    Icon: TriangleAlertIcon,
    color: "border-amber-600 text-amber-600 dark:border-amber-400 dark:text-amber-400",
  },
  caution: {
    title: "Caution",
    Icon: OctagonAlertIcon,
    color: "border-destructive text-destructive",
  },
} as const;

/** Matches the marker that starts a GitHub alert, and the line break after it. */
const ALERT_MARKER = /^\[!(note|tip|important|warning|caution)\]\s*/i;

/** A node of the HTML tree, with only the fields that the alert walk reads. */
interface HtmlNode {
  readonly type: string;
  readonly tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  readonly children?: ReadonlyArray<HtmlNode>;
}

/**
 * Marks each quote that starts with a GitHub alert marker, and takes the marker out of its text.
 * It runs after the sanitizer, which would take the mark away.
 */
const markAlerts = (node: HtmlNode) => {
  node.children?.forEach(markAlerts);

  const paragraph =
    node.tagName === "blockquote"
      ? node.children?.find((child) => child.type === "element")
      : undefined;
  const text = paragraph?.tagName === "p" ? paragraph.children?.[0] : undefined;
  const value = text?.type === "text" ? (text.value ?? "") : "";
  const marker = ALERT_MARKER.exec(value);
  if (marker === null || text === undefined) {
    return;
  }

  text.value = value.slice(marker[0].length);
  node.properties = { ...node.properties, dataAlert: marker[1]!.toLowerCase() };
};

/**
 * Places an image on its line as GitHub does. GitHub keeps the old `align` attribute, and the
 * browser reads `middle` as the middle of the image on the baseline of the text.
 */
const verticalAlignOf = (align: string | undefined) => {
  if (align === undefined) {
    return "baseline";
  }

  if (align === "middle") {
    return "-webkit-baseline-middle";
  }

  return align === "absmiddle" ? "middle" : align;
};

/** The HTML plugins of a message: Streamdown's own, then the alert marks. */
const REHYPE_PLUGINS = [...Object.values(defaultRehypePlugins), () => markAlerts];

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

/** Shows a GitHub alert as GitHub does: a colored edge and a title with its icon. Other quotes stay quotes. */
function MarkdownQuote({ children, ...props }: ComponentProps<"blockquote"> & ExtraProps) {
  const kind = (props as { "data-alert"?: keyof typeof ALERTS })["data-alert"];
  if (kind === undefined) {
    return <defaultComponents.blockquote {...props}>{children}</defaultComponents.blockquote>;
  }

  const alert = ALERTS[kind];

  return (
    <div className={`my-4 border-l-2 pl-4 ${alert.color}`}>
      <p className="flex items-center gap-2 font-medium">
        <alert.Icon className="size-4" />
        {alert.title}
      </p>
      <div className="text-foreground">{children}</div>
    </div>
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
  fromGitHub = false,
}: {
  children: string;
  botId: BotId;
  references: References;
  typed?: boolean;
  /** Shows the images and videos that the message embeds. A message from another bot embeds them as a reply does. */
  showsMedia?: boolean;
  /** The text comes from GitHub, so its images show as GitHub shows them: in the text, at their own size. */
  fromGitHub?: boolean;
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

  /** Draws an embedded image. A bot's image opens in a frame, and GitHub's image keeps its own size in the text. */
  const image = ({ src, alt, width, height, ...props }: ComponentProps<"img"> & ExtraProps) => {
    if (typeof src !== "string") {
      return null;
    }

    if (!fromGitHub) {
      return <MarkdownMedia botId={botId} src={src} alt={alt ?? ""} />;
    }

    // Tailwind's base styles set the height and the vertical alignment of each image, so the HTML's values go in the style.
    return (
      <img
        src={src}
        alt={alt ?? ""}
        style={{
          width: width === undefined ? undefined : Number(width),
          height: height === undefined ? undefined : Number(height),
          verticalAlign: verticalAlignOf((props as { align?: string }).align),
        }}
        className="inline max-w-full"
      />
    );
  };

  /**
   * Opens a link to a pull request in the right pane. A chip that the composer wrote opens there too,
   * at its file for lines. All other links, such as one to a comment, open as before.
   */
  const a = (props: ComponentProps<"a"> & ExtraProps) => {
    const href = props.href ?? "";
    const chip =
      typeof props.children === "string" ? pullRequestChipOf(props.children, href) : null;

    if (chip !== null) {
      return (
        <PullRequestLink
          botId={botId}
          pullRef={chip.ref}
          url={href}
          file={chip.kind === "lines" ? chip.path : null}
        >
          <defaultComponents.a {...props} className="no-underline">
            <PullRequestChipLabel chip={chip} />
          </defaultComponents.a>
        </PullRequestLink>
      );
    }

    const link = <defaultComponents.a {...props} />;
    const [pullRef] = pullRequestsIn(href);
    if (pullRef === undefined || !isPullRequestPage(href)) {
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
      rehypePlugins={REHYPE_PLUGINS}
      components={
        showsMedia
          ? { code: ChipOrCode, img: image, a, blockquote: MarkdownQuote }
          : { code: ChipOrCode, a, blockquote: MarkdownQuote }
      }
    >
      {markdown}
    </Streamdown>
  );
}
