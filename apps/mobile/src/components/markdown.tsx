import {
  botFileUrl,
  CHIP_MARK,
  prepareReferences,
  readMediaSource,
  type KnownNames,
} from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import * as WebBrowser from "expo-web-browser";
import { Linking, Text as ReactNativeText, useColorScheme, View } from "react-native";
import {
  EnrichedMarkdownText,
  type LinkPillContent,
  type MarkdownStyle,
} from "react-native-enriched-markdown";

import { ImageAttachment, VideoAttachment } from "@/components/media";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import {
  BOLD_FONT_FAMILY,
  FONT_FAMILY,
  MEDIUM_FONT_FAMILY,
  MONO_FAMILY,
  SEMIBOLD_FONT_FAMILY,
} from "@/components/ui/text";
import { useCharacterPictures } from "@/hooks/use-character-pictures";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { SKILL_PICTURE } from "@/utils/skill-picture";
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
const BODY_TEXT: TextKind = { size: 17, lineHeight: 22, weight: 400 };

/**
 * The text of the blocks that do not use the body text. The headings are smaller than in the web
 * client, because a bubble on a phone is narrow. The large ones have the tracking of the web headings.
 */
const BLOCK_TEXT: Record<string, TextKind> = {
  heading1: { size: 22, lineHeight: 28, weight: 600, letterSpacing: -0.33 },
  heading2: { size: 20, lineHeight: 25, weight: 600, letterSpacing: -0.3 },
  heading3: { size: 18, lineHeight: 23, weight: 600 },
  heading4: { size: 17, lineHeight: 22, weight: 600 },
  heading5: { size: 17, lineHeight: 22, weight: 600 },
  heading6: { size: 17, lineHeight: 22, weight: 600 },
  th: { size: 14, lineHeight: 20, weight: 600 },
  td: { size: 14, lineHeight: 20, weight: 400 },
};

/** The space between two blocks, as in the web client. The first and the last block add no space. */
const BLOCK_GAP = 16;

/** A heading has more room above it and less room under it than the space between two blocks. */
const HEADING_SHIFT = 8;

/** Opens a link of a message. A web page opens in the in-app browser, so the operator stays in the app. */
function openLink(href: string) {
  if (/^https?:\/\//i.test(href)) {
    void WebBrowser.openBrowserAsync(href);

    return;
  }

  void Linking.openURL(href);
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
  const { path, onHost, video } = readMediaSource(src);

  // Without a server, such as in a template, there is nobody to serve a file of a host.
  if (onHost && files === undefined) {
    return null;
  }

  const url = onHost && files !== undefined ? botFileUrl(files.origin, files.botId, path) : src;
  const name = alt || path.split("/").at(-1) || "Image";

  if (video) {
    return <VideoAttachment url={url} name={name} />;
  }

  return <ImageAttachment url={url} name={name} />;
}

/**
 * Matches fenced code, and inline code with its text. Inline code includes the marks around it,
 * such as `**`, when a space can stand on their outer side.
 */
const CODE = /```[\s\S]*?(?:```|$)|(?:(?<!\S)[*_~]+)?`([^`\n]+)`(?:[*_~]+(?![\p{L}\p{N}]))?/gu;

/** A space of a quarter of the font size. With the space of the sentence, it makes room for the padding of the fill of inline code. */
const CODE_ROOM = "\u2005";

/** Matches a character of the marks that make text bold, italic or struck through. */
const STYLE_MARK = /[*_~]/;

/**
 * Puts a narrow space before and after inline code. The patch of the renderer draws the fill of
 * inline code 4 wider at each end, as the padding of the web client, and the narrow space is the
 * room for it. A fence stays as it is. A mark such as `**` gets no narrow space on its inner side,
 * because it would not make the text bold then.
 */
const makeRoomForCode = (markdown: string) =>
  markdown.replace(CODE, (match, code: string | undefined, offset: number) => {
    if (code === undefined) {
      return match;
    }

    const roomBefore = STYLE_MARK.test(markdown.charAt(offset - 1)) ? "" : CODE_ROOM;
    const roomAfter = STYLE_MARK.test(markdown.charAt(offset + match.length)) ? "" : CODE_ROOM;

    return `${roomBefore}${match}${roomAfter}`;
  });

/** Leaves only the actions of the system in the toolbar of a selection. */
const SELECTION_MENU = { copyAsMarkdown: { enabled: false } };

/** No bots, for a text without references. */
const NO_BOTS: ReadonlyArray<BotSummary> = [];

/** Matches the inline code that stands for a chip, and captures the chip mark with the index. */
const CHIP_CODE = new RegExp(`\`(${CHIP_MARK}\\d+)\``, "g");

/**
 * Turns the inline code that stands for a chip into a link, which the renderer draws as a pill.
 * On iOS, a pill takes the font of the text that it replaces, and inline code is smaller than the
 * body text.
 */
const linkChips = (markdown: string) => markdown.replace(CHIP_CODE, "[$1]($1)");

/**
 * Renders the Markdown of a message with the looks of the web client. `inverted` is for the
 * operator's blue bubble. `files` lets a bot reply show the images and videos of its host. With
 * `references`, each reference to a known skill or bot shows as a chip. A message that the operator
 * `typed` keeps each line break. The operator can select the text only while `selecting`.
 */
export function Markdown({
  children,
  inverted = false,
  files,
  references,
  typed = false,
  selecting = false,
}: {
  children: string;
  inverted?: boolean;
  files?: MessageFiles;
  references?: References;
  typed?: boolean;
  selecting?: boolean;
}) {
  const prepared =
    references === undefined ? undefined : prepareReferences(children, references.known, typed);
  const foreground = useCssVariable(inverted ? "--bubble-sent-foreground" : "--foreground");
  // On the blue bubble, only white stands out.
  const selection = useCssVariable(inverted ? "--bubble-sent-foreground" : "--bubble-sent");
  // Android only. The handles hang out of the bubble, so on the blue one they need a color that also shows on the page.
  const selectionHandle = useCssVariable(inverted ? "--foreground" : "--bubble-sent");
  const mutedForeground = useCssVariable("--muted-foreground");
  const background = useCssVariable("--background");
  const border = useCssVariable("--border");
  const sidebar = useCssVariable("--sidebar");

  const heading = (kind: TextKind) => ({
    fontFamily: SEMIBOLD_FONT_FAMILY,
    fontSize: kind.size,
    lineHeight: kind.lineHeight,
    fontWeight: String(kind.weight),
    color: foreground,
    marginTop: HEADING_SHIFT,
    marginBottom: BLOCK_GAP - HEADING_SHIFT,
  });

  const markdownStyle: MarkdownStyle = {
    paragraph: {
      fontFamily: FONT_FAMILY,
      fontSize: BODY_TEXT.size,
      lineHeight: BODY_TEXT.lineHeight,
      fontWeight: String(BODY_TEXT.weight),
      color: foreground,
      marginTop: 0,
      marginBottom: BLOCK_GAP,
    },
    h1: heading(BLOCK_TEXT.heading1!),
    h2: heading(BLOCK_TEXT.heading2!),
    h3: heading(BLOCK_TEXT.heading3!),
    h4: heading(BLOCK_TEXT.heading4!),
    h5: heading(BLOCK_TEXT.heading5!),
    h6: heading(BLOCK_TEXT.heading6!),
    strong: {
      // Android finds the bold weight in the variable font, and would thicken a font that is bold itself.
      fontFamily: process.env.EXPO_OS === "ios" ? BOLD_FONT_FAMILY : FONT_FAMILY,
      fontWeight: "bold",
    },
    em: { fontFamily: FONT_FAMILY },
    link: { fontFamily: FONT_FAMILY, color: foreground, underline: true },
    linkVariants: {
      [`^${CHIP_MARK}`]: {
        // The chips of the message field have the medium weight too.
        fontFamily: MEDIUM_FONT_FAMILY,
        color: foreground,
        backgroundColor: translucent(foreground, 0.15),
        underline: false,
        pill: { borderRadius: 6, paddingHorizontal: 4, paddingVertical: 0 },
      },
    },
    code: {
      fontFamily: MONO_FAMILY,
      // 0.9 of the body size, as in the web client.
      fontSize: 13.5,
      color: foreground,
      // On the blue of a sent bubble, a light fill of the white text keeps the code readable.
      backgroundColor: inverted ? translucent(foreground, 0.2) : translucent(background, 0.6),
      borderColor: "transparent",
    },
    blockquote: {
      fontFamily: FONT_FAMILY,
      fontSize: BODY_TEXT.size,
      lineHeight: BODY_TEXT.lineHeight,
      color: mutedForeground,
      backgroundColor: "transparent",
      borderColor: translucent(mutedForeground, 0.3),
      borderWidth: 4,
      gapWidth: 16,
      marginBottom: BLOCK_GAP,
    },
    list: {
      fontFamily: FONT_FAMILY,
      fontSize: BODY_TEXT.size,
      lineHeight: BODY_TEXT.lineHeight,
      color: foreground,
      bulletColor: mutedForeground,
      markerColor: foreground,
      markerMinWidth: 16,
      gapWidth: 8,
      marginLeft: 24,
      itemSpacing: 8,
      marginBottom: BLOCK_GAP,
    },
    thematicBreak: { color: border, height: 1, marginTop: 8, marginBottom: 8 + BLOCK_GAP },
    table: {
      fontFamily: FONT_FAMILY,
      headerFontFamily: SEMIBOLD_FONT_FAMILY,
      fontSize: BLOCK_TEXT.td!.size,
      lineHeight: BLOCK_TEXT.td!.lineHeight,
      color: foreground,
      headerTextColor: foreground,
      headerBackgroundColor: sidebar,
      rowEvenBackgroundColor: sidebar,
      rowOddBackgroundColor: sidebar,
      borderColor: border,
      borderWidth: 1,
      borderRadius: 8,
      cellPaddingHorizontal: 16,
      cellPaddingVertical: 8,
      marginBottom: BLOCK_GAP,
    },
  };

  const characterPictures = useCharacterPictures(references?.bots ?? NO_BOTS);
  const linkPillContent = Object.fromEntries(
    (prepared?.chips ?? []).map((chip, index) => {
      const picture = chip.kind === "skill" ? SKILL_PICTURE : characterPictures.get(chip.name);
      const content: LinkPillContent = { label: chip.name };

      // The picture of a bot is not there until its drawing is ready.
      if (picture !== undefined) {
        content.iconUri = picture;
      }

      // A skill takes the color of the text. A bot keeps its own colors.
      if (chip.kind === "skill") {
        content.iconTintColor = foreground;
      }

      return [`${CHIP_MARK}${index}`, content];
    }),
  );

  return (
    <EnrichedMarkdownText
      markdown={makeRoomForCode(prepared === undefined ? children : linkChips(prepared.markdown))}
      flavor="github"
      // Our patch of the renderer selects all the text when this turns on.
      selectable={selecting}
      // iOS makes the lighter highlight itself, from the color of the handles.
      selectionColor={
        process.env.EXPO_OS === "ios" ? selection : translucent(selection, inverted ? 0.3 : 0.28)
      }
      selectionHandleColor={selectionHandle}
      selectionMenuConfig={SELECTION_MENU}
      // A quote and a table would open their own menu on a long press, instead of the menu of the message.
      enableBlockContextMenu={false}
      // The first block of a message stands at the top of the bubble, also when it is a heading.
      containerStyle={{ marginTop: /^#{1,6} /.test(children) ? -HEADING_SHIFT : 0 }}
      markdownStyle={markdownStyle}
      // A sum of money, such as $5, is no formula.
      md4cFlags={{ latexMath: false }}
      linkPillContent={linkPillContent}
      onLinkPress={({ url }) => {
        // A chip names a skill or a bot. It opens nothing.
        if (!url.startsWith(CHIP_MARK)) {
          openLink(url);
        }
      }}
      renderers={{
        code: (block) => <MarkdownCodeBlock code={block.code} language={block.language} />,
        image: (block) => (
          // A block takes the full width. In a row, the frame of a picture is as wide as the picture.
          <View className="flex-row">
            <MarkdownMedia files={files} src={block.url} alt={block.altText} />
          </View>
        ),
      }}
    />
  );
}
