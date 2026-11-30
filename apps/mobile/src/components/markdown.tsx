import MarkdownDisplay, {
  createMarkdownIt,
  hasParents,
  type ASTNode,
  type RenderRules,
} from "@ronradtke/react-native-markdown-display";
import { CHIP_MARK, prepareTyped, type KnownNames } from "@clots/client-runtime";
import { BOT_FILES_PATH, type BotId, type BotSummary } from "@clots/contracts";
import * as WebBrowser from "expo-web-browser";
import type { ReactNode } from "react";
import { Linking, ScrollView, Text as ReactNativeText, useColorScheme, View } from "react-native";

import { ImageAttachment, VideoAttachment } from "@/components/media";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { CHIP_HEIGHT, LineChip, ReferenceChip } from "@/components/ui/reference-chip";
import { fontOf, MONO_FAMILY } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { translucent } from "@/utils/translucent";

/** The server and the bot of a message, which serve the files that the message embeds. */
interface MessageFiles {
  readonly origin: string;
  readonly botId: BotId;
}

/** The known skills and bots, so that the references in a message show as chips. */
interface References {
  readonly known: KnownNames;
  readonly bots: ReadonlyArray<BotSummary>;
}

/** The size, the line height, the weight and the tracking of a line of text. */
interface TextKind {
  readonly size: number;
  readonly lineHeight: number;
  readonly weight: number;
  readonly letterSpacing?: number;
}

/** The text of a paragraph. */
const BODY_TEXT: TextKind = { size: 15, lineHeight: 22, weight: 400 };

/**
 * The text of the blocks that do not use the body text. The headings are smaller than in the web
 * client, because a bubble on a phone is narrow. The large ones have the tracking of the web headings.
 */
const BLOCK_TEXT: Record<string, TextKind> = {
  heading1: { size: 20, lineHeight: 26, weight: 600, letterSpacing: -0.3 },
  heading2: { size: 18, lineHeight: 24, weight: 600, letterSpacing: -0.27 },
  heading3: { size: 16, lineHeight: 22, weight: 600 },
  heading4: { size: 15, lineHeight: 22, weight: 600 },
  heading5: { size: 15, lineHeight: 22, weight: 600 },
  heading6: { size: 15, lineHeight: 22, weight: 600 },
  th: { size: 14, lineHeight: 20, weight: 600 },
  td: { size: 14, lineHeight: 20, weight: 400 },
};

/** The most characters of inline code that stand on a rounded chip. A chip does not break, so it must fit in the narrowest bubble. */
const CHIP_CODE_LENGTH = 24;

/** The space between two blocks, as in the web client. The first and the last block add no space. */
const BLOCK_GAP = 16;

/** A heading has more room above it and less room under it than the space between two blocks. */
const HEADING_SHIFT = 8;

/** The width of the marker of a list item. */
const MARKER_WIDTH = 16;

/** Matches the files that show as a video and not as a picture. */
const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;

/**
 * Parses a message, and makes a link of an address that stands bare in the text, as the web client
 * does. Only an address with a scheme is a link: a file name such as `notes.md` looks like a domain.
 */
const PARSER = createMarkdownIt().set({ linkify: true });
PARSER.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

/** Opens a link of a message. A web page opens in the in-app browser, so the operator stays in the app. */
function openLink(href: string) {
  if (/^https?:\/\//i.test(href)) {
    void WebBrowser.openBrowserAsync(href);

    return;
  }

  void Linking.openURL(href);
}

/** Undoes the percent encoding that the parser gives a path, such as `%20` for a space. A broken escape keeps the path as written. */
function decodePath(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Shows a fence or an indented block of code, with its language and a button that copies it. */
function MarkdownCodeBlock({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language);
  const colorName = useColorScheme() === "dark" ? "--shiki-dark" : "--shiki-light";

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>{language || "text"}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines === undefined
          ? code
          : lines.map((line, lineIndex) => (
              <ReactNativeText key={lineIndex}>
                {line.map((token, tokenIndex) => {
                  const color = token.htmlStyle?.[colorName];

                  return (
                    <ReactNativeText
                      key={tokenIndex}
                      style={color === undefined ? null : { color }}
                    >
                      {token.content}
                    </ReactNativeText>
                  );
                })}
                {lineIndex < lines.length - 1 && "\n"}
              </ReactNativeText>
            ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/**
 * Shows an image or a video that a message embeds. A bot gives a file on its host by its absolute
 * path, so the server serves it.
 */
function MarkdownMedia({
  files,
  src,
  alt,
}: {
  files: MessageFiles | undefined;
  src: string;
  alt: string;
}) {
  const path = decodePath(src.replace(/^file:\/\//, ""));
  const onHost = path.startsWith("/") && !path.startsWith("//");

  // Without a server, such as in a template, there is nobody to serve a file of a host.
  if (onHost && files === undefined) {
    return null;
  }

  const url = onHost
    ? `${files?.origin}${BOT_FILES_PATH}/${files?.botId}?path=${encodeURIComponent(path)}`
    : src;
  const name = alt || path.split("/").at(-1) || "Image";

  if (VIDEO_FILE.test(path)) {
    return <VideoAttachment url={url} name={name} />;
  }

  return <ImageAttachment url={url} name={name} />;
}

/** Removes the newline at the end of a block of code, which would show as an empty line. */
const withoutLastNewline = (code: string) => (code.endsWith("\n") ? code.slice(0, -1) : code);

/** Passes the rows of a table on to the table, which puts their cells in columns. */
const passCells = (_node: ASTNode, children: ReactNode[]) => children;

/**
 * Renders the Markdown of a message with the looks of the web client. `inverted` is for the
 * operator's dark bubble. `files` lets a bot reply show the images and videos of its host. With
 * `references`, it renders what the operator wrote, with its chips.
 */
export function Markdown({
  children,
  inverted = false,
  files,
  references,
}: {
  children: string;
  inverted?: boolean;
  files?: MessageFiles;
  references?: References;
}) {
  const typed = references === undefined ? undefined : prepareTyped(children, references.known);
  const foreground = useCssVariable(inverted ? "--primary-foreground" : "--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  const background = useCssVariable("--background");
  const border = useCssVariable("--border");
  const marker = {
    ...fontOf(BODY_TEXT.weight, BODY_TEXT.size),
    fontSize: BODY_TEXT.size,
    lineHeight: BODY_TEXT.lineHeight,
    color: mutedForeground,
    minWidth: MARKER_WIDTH,
    marginRight: 8,
  };

  const heading: RenderRules[string] = (node, headingChildren) => (
    <View
      key={node.key}
      style={{ marginTop: node.index === 0 ? 0 : HEADING_SHIFT, marginBottom: -HEADING_SHIFT }}
    >
      {headingChildren}
    </View>
  );

  const codeBlock: RenderRules[string] = (node) => {
    const language =
      typeof node.sourceInfo === "string" ? node.sourceInfo.trim().split(/\s+/)[0] : "";

    return (
      <MarkdownCodeBlock
        key={node.key}
        code={withoutLastNewline(node.content)}
        language={language ?? ""}
      />
    );
  };

  return (
    <MarkdownDisplay
      markdownit={PARSER}
      style={{
        paragraph: { marginTop: 0, marginBottom: 0 },
        strong: fontOf(600, BODY_TEXT.size),
        hr: { backgroundColor: border, height: 1, marginVertical: 8 },
        blockquote: {
          backgroundColor: "transparent",
          borderColor: translucent(mutedForeground, 0.3),
          borderLeftWidth: 4,
          marginLeft: 0,
          paddingLeft: 16,
          paddingRight: 0,
          gap: BLOCK_GAP,
        },
      }}
      rules={{
        body: (node, blocks) => (
          <View key={node.key} style={{ gap: BLOCK_GAP }}>
            {blocks}
          </View>
        ),
        heading1: heading,
        heading2: heading,
        heading3: heading,
        heading4: heading,
        heading5: heading,
        heading6: heading,
        /**
         * The marker is a text with the size and the line height of the body, so it stands on the
         * baseline of the first line. A list in an item starts 24 in, as in the web client: that is
         * the width of the marker and its gap.
         */
        list_item: (node, content, parents) => {
          const list = parents[0];
          const first = Number(list?.attributes.start ?? 1);
          const ordered = list?.type === "ordered_list";

          return (
            <View key={node.key} className="flex-row py-1">
              <ReactNativeText
                style={[marker, ordered ? { color: foreground } : { width: MARKER_WIDTH }]}
              >
                {ordered ? `${first + node.index}${node.markup}` : "\u2022"}
              </ReactNativeText>
              {/* A bubble is as wide as its content, so the text of an item shrinks to fit and does not grow. */}
              <View className="shrink">{content}</View>
            </View>
          );
        },
        /**
         * One text holds a whole line of words, and it sets the font for all of them. The words
         * inside take the font from it, so a bold word or a link changes only what it must.
         */
        textgroup: (node, words, parents) => {
          // A picture or a video is a block, not a word in a line.
          if (node.children.every((child) => child.type === "image")) {
            return (
              <View key={node.key} className="items-start gap-1.5">
                {words}
              </View>
            );
          }

          const block = parents.find((parent) => parent.type in BLOCK_TEXT);
          const kind = block === undefined ? BODY_TEXT : BLOCK_TEXT[block.type]!;
          const quoted = hasParents(parents, "blockquote");

          return (
            <ReactNativeText
              key={node.key}
              style={{
                ...fontOf(kind.weight, kind.size),
                fontSize: kind.size,
                lineHeight: kind.lineHeight,
                letterSpacing: kind.letterSpacing,
                color: quoted ? mutedForeground : foreground,
                fontStyle: quoted ? "italic" : "normal",
              }}
            >
              {words}
            </ReactNativeText>
          );
        },
        text: (node) => <ReactNativeText key={node.key}>{node.content}</ReactNativeText>,
        link: (node, words) => (
          <ReactNativeText
            key={node.key}
            accessibilityRole="link"
            onPress={() => openLink(node.attributes.href ?? "")}
            style={{
              ...fontOf(500, BODY_TEXT.size),
              textDecorationLine: "underline",
            }}
          >
            {words}
          </ReactNativeText>
        ),
        /**
         * Long code is a text in the line, so it breaks as the words around it do. A text in a
         * line takes no padding and no rounded corners: a thin space at each end keeps the fill
         * off the letters, and the corners are square.
         */
        code_inline: (node) => {
          const chip = node.content.startsWith(CHIP_MARK)
            ? typed?.chips[Number(node.content.slice(1))]
            : undefined;

          // The inline code that names a chip shows as that chip. All other code shows as code.
          if (chip !== undefined) {
            return (
              <ReferenceChip
                key={node.key}
                kind={chip.kind}
                name={chip.name}
                bot={references?.bots.find(
                  (candidate) => chip.kind === "bot" && candidate.name === chip.name,
                )}
                color={foreground}
                size={BODY_TEXT.size}
              />
            );
          }

          // Short code stands on a rounded chip, which cannot break. Long code must break with the line.
          if (node.content.length <= CHIP_CODE_LENGTH) {
            return (
              <LineChip key={node.key} fill={translucent(background, 0.6)} size={BODY_TEXT.size}>
                <ReactNativeText
                  numberOfLines={1}
                  style={{
                    fontFamily: MONO_FAMILY,
                    fontSize: 13.5,
                    lineHeight: CHIP_HEIGHT,
                    color: foreground,
                  }}
                >
                  {node.content}
                </ReactNativeText>
              </LineChip>
            );
          }

          return (
            <ReactNativeText
              key={node.key}
              // 0.9 of the body size, as in the web client.
              style={{
                fontFamily: MONO_FAMILY,
                fontSize: 13.5,
                backgroundColor: translucent(background, 0.6),
              }}
            >
              {"\u2009"}
              {node.content}
              {"\u2009"}
            </ReactNativeText>
          );
        },
        fence: codeBlock,
        code_block: codeBlock,
        image: (node) => (
          <MarkdownMedia
            key={node.key}
            files={files}
            src={node.attributes.src ?? ""}
            alt={node.attributes.alt ?? ""}
          />
        ),
        /**
         * The cells stand in columns, so each column is as wide as its widest cell. Each cell is one
         * line of the same height, so the cells of a row stand in one line across the columns.
         */
        table: (node, cells) => {
          const columnCount = node.children[0]?.children[0]?.children.length ?? 1;
          const allCells = cells.flat(2);

          return (
            <View key={node.key} className="rounded-lg border border-border bg-sidebar p-2">
              <ScrollView
                // A wide table scrolls sideways, so it does not press its columns together.
                horizontal
                showsHorizontalScrollIndicator={false}
                // A sideways scroll view grows to fill a list item. This one is as high as its rows.
                className="grow-0"
              >
                {Array.from({ length: columnCount }, (_, column) => (
                  <View key={column}>
                    {allCells.filter((_, index) => index % columnCount === column)}
                  </View>
                ))}
              </ScrollView>
            </View>
          );
        },
        thead: passCells,
        tbody: passCells,
        tr: passCells,
        th: (node, words) => (
          <View key={node.key} className="h-9 justify-center px-4">
            {words}
          </View>
        ),
        td: (node, words) => (
          <View key={node.key} className="h-9 justify-center border-t border-border px-4">
            {words}
          </View>
        ),
      }}
    >
      {typed?.markdown ?? children}
    </MarkdownDisplay>
  );
}
