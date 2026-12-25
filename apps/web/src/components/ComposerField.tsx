import { Character } from "@clots/character";
import type { BotId, BotSummary } from "@clots/contracts";
import {
  mergeAttributes,
  Node,
  resolveExtensions,
  type Editor,
  type JSONContent,
} from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { BoxIcon } from "lucide-react";
import { createContext, use, useImperativeHandle, useState, type Ref } from "react";

import { useMountEffect } from "@/hooks/use-mount-effect";

import { client, useStore } from "../client.ts";
import {
  CHIP_LINK,
  CHIP_MARK,
  findReferenceQuery,
  knownNames,
  matchItems,
  botsByMention,
  mentionableBots,
  pullRequestChipOf,
  splitReferences,
  type KnownNames,
  type ReferenceKind,
} from "@clots/client-runtime";
import type { ChatInsert, ChipLink } from "../pull-requests.ts";
import { ReferencePicker, type PickerItem } from "./ReferencePicker.tsx";
import { PullRequestChipLabel, ReferenceChip } from "./ReferenceText.tsx";

/** The most items that the picker lists at once. The operator narrows the list by typing. */
const MAX_LISTED_ITEMS = 50;

/** The character that stands for a chip when the field reads the text before the caret. */
const CHIP_CHARACTER = "￼";

/** What the composer can ask of the field. */
export interface ComposerFieldHandle {
  clear(): void;
  /** Puts text back in the field, for example after a failed send. Known references become chips. */
  setText(text: string): void;
  /** Puts the caret at the end of the text. */
  focus(): void;
  /** Types text at the caret, such as the text of a voice recording, with a space before it when needed. */
  insertText(text: string): void;
  /** Adds a comment on lines of a pull request: its chips, then the comment, on a new line. */
  addPullRequestComment(insert: ChatInsert): void;
}

/** The attributes of a reference chip. */
interface ReferenceAttributes {
  readonly kind: ReferenceKind;
  readonly name: string;
}

/** Writes a reference the way Claude reads it: `/name` for a skill, `@Name` for a bot. */
const referenceText = ({ kind, name }: ReferenceAttributes) =>
  `${kind === "skill" ? "/" : "@"}${name}`;

/** The bots by the names that a mention can have. The chips in the field find their character in it. */
const MentionedBots = createContext<ReadonlyArray<BotSummary>>([]);

/** Draws a reference in the field as the same chip that a sent message shows. */
function ReferenceNodeView({ node }: NodeViewProps) {
  const { kind, name } = node.attrs as { kind: ReferenceKind; name: string };
  const bot = use(MentionedBots).find((candidate) => kind === "bot" && candidate.name === name);

  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      <ReferenceChip kind={kind} name={name} bot={bot} />
    </NodeViewWrapper>
  );
}

/**
 * A reference to a skill or a bot in the field. It is one unit: the caret steps over it and
 * Backspace removes it whole. As text it becomes `/name` or `@Name`, which is what Claude reads.
 */
const ReferenceNode = Node.create({
  name: "reference",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { kind: { default: "skill" }, name: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "span[data-reference]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-reference": "" }, HTMLAttributes)];
  },
  renderText({ node }) {
    return referenceText(node.attrs as ReferenceAttributes);
  },
  renderMarkdown: (node) => referenceText(node.attrs as ReferenceAttributes),
  addNodeView() {
    return ReactNodeViewRenderer(ReferenceNodeView);
  },
});

/** Writes a pull request chip as the markdown link that Claude reads. */
const chipLinkText = ({ text, href }: ChipLink) => `[${text}](${href})`;

/** Draws a pull request chip in the field as the same chip that a sent message shows. */
function PullRequestChipNodeView({ node }: NodeViewProps) {
  const { text, href } = node.attrs as ChipLink;
  const chip = pullRequestChipOf(text, href);

  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      {chip === null ? text : <PullRequestChipLabel chip={chip} />}
    </NodeViewWrapper>
  );
}

/**
 * A pull request, or lines of one of its files, in the field. It is one unit, as a reference is. As
 * text it becomes a markdown link with the URL and the path, which is what Claude reads.
 */
const PullRequestChipNode = Node.create({
  name: "pullRequestChip",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { text: { default: "" }, href: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "span[data-pull-request-chip]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-pull-request-chip": "" }, HTMLAttributes)];
  },
  renderText({ node }) {
    return chipLinkText(node.attrs as ChipLink);
  },
  renderMarkdown: (node) => chipLinkText(node.attrs as ChipLink),
  addNodeView() {
    return ReactNodeViewRenderer(PullRequestChipNodeView);
  },
});

/**
 * The formats that the field writes as markdown. Typing their markdown, such as `**`, a backtick or
 * `1. ` or `> `, formats the text at once. Headings stay on, because the editor drops the whole
 * text when the parser makes a node that it lacks, such as a `##` heading in the instructions of a
 * template. Links stay off: they would turn a bare URL into `[url](url)`.
 */
const FORMATS = StarterKit.configure({
  dropcursor: false,
  gapcursor: false,
  link: false,
  trailingNode: false,
  underline: false,
});

/** Matches a line that opens a markdown code block, with an optional language such as `ts`. */
const CODE_FENCE = /^(?:```|~~~)([a-z]*)$/;

/** Reads markdown into field content, before the editor exists, such as for a saved draft. */
const markdown = new MarkdownManager({
  extensions: resolveExtensions([FORMATS, ReferenceNode, PullRequestChipNode]),
});

/** The private method of the markdown package that escapes plain text. */
type TextEncoder = (text: string, node: JSONContent, parent: JSONContent | null) => string;

/**
 * Makes the field write plain text as typed, so that the bot gets `foo_bar` and not `foo\_bar`.
 * The package escapes every markdown character, so that a draft reads back unchanged. Text that
 * markdown would read as formatting, such as `2*3*4`, keeps those escapes.
 */
const keepPlainText = (manager: MarkdownManager) => {
  const escaping = manager as unknown as { encodeTextForMarkdown?: TextEncoder };
  const escape = escaping.encodeTextForMarkdown?.bind(manager);

  // A later version of the package can rename the method. Then the text keeps its escapes, which is safe.
  if (escape === undefined) {
    return;
  }

  escaping.encodeTextForMarkdown = (text, node, parent) => {
    const escaped = escape(text, node, parent);
    if (escaped === text) {
      return text;
    }

    const [block] = manager.parse(text).content ?? [];
    const [only, ...rest] = block?.content ?? [];
    const readsAsText =
      block?.type === "paragraph" &&
      rest.length === 0 &&
      only?.type === "text" &&
      only.text === text &&
      only.marks === undefined;

    return readsAsText ? text : escaped;
  };
};

/** Splits text into the pull request chip links that the composer wrote and the text between them. */
const splitChipLinks = (text: string) => {
  const parts: Array<{ text: string; link: ChipLink | null }> = [];
  let last = 0;

  for (const match of text.matchAll(CHIP_LINK)) {
    const [whole, linkText, href] = match as unknown as [string, string, string];
    if (pullRequestChipOf(linkText, href) === null) {
      continue;
    }

    parts.push({ text: text.slice(last, match.index), link: null });
    parts.push({ text: whole, link: { text: linkText, href } });
    last = match.index + whole.length;
  }

  parts.push({ text: text.slice(last), link: null });

  return parts;
};

/**
 * Builds the field's content from markdown, such as a saved draft, with a chip for each known
 * reference. The chips leave the text before the parse, because a name or a path can hold
 * characters that markdown reads as formatting.
 */
const toContent = (text: string, known: KnownNames): JSONContent => {
  // The parser gives an empty text no paragraph. A read-only editor never adds one, so it would show no placeholder.
  if (text === "") {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  const parts = splitChipLinks(text).flatMap((part) =>
    part.link === null
      ? splitReferences(part.text, known).map(({ text: piece, reference }) => ({
          text: piece,
          chip:
            reference === null
              ? null
              : { type: "reference", attrs: reference as Record<string, string> },
        }))
      : [{ text: part.text, chip: { type: "pullRequestChip", attrs: { ...part.link } } }],
  );
  const chips = parts.flatMap(({ text: piece, chip }) =>
    chip === null ? [] : [{ text: piece, chip }],
  );
  const parsed = markdown.parse(
    parts.map((part) => (part.chip === null ? part.text : CHIP_MARK)).join(""),
  );
  let next = 0;

  /** Puts the chips back in place of their placeholders. Code takes text only, so a chip there stays its text. */
  const restore = (node: JSONContent, inCode: boolean): JSONContent[] => {
    if (node.type !== "text") {
      const code = inCode || node.type === "codeBlock";

      return [
        {
          ...node,
          ...(node.content === undefined
            ? {}
            : { content: node.content.flatMap((child) => restore(child, code)) }),
        },
      ];
    }

    const pieces = (node.text ?? "").split(CHIP_MARK);
    const keepText = inCode || node.marks?.some((mark) => mark.type === "code") === true;

    return pieces.flatMap((piece, index) => {
      const textNode = piece === "" ? [] : [{ ...node, text: piece }];
      if (index === pieces.length - 1) {
        return textNode;
      }

      const chip = chips[next++]!;
      const restored: JSONContent = keepText ? { ...node, text: chip.text } : chip.chip;

      return [...textNode, restored];
    });
  };

  return restore(parsed, false)[0]!;
};

/**
 * Turns the known references of the open document into chips, one by one. The caret, the scroll
 * position and the undo history stay as they are, because the rest of the document does not change.
 */
const chipKnownReferences = (editor: Editor, known: KnownNames) => {
  const { doc, schema, tr } = editor.state;

  doc.descendants((block, blockPosition) => {
    if (!block.isTextblock || block.type.spec.code) {
      return;
    }

    const text = block.textBetween(0, block.content.size, undefined, (leaf) =>
      leaf.type.name === "hardBreak" ? "\n" : CHIP_CHARACTER,
    );
    let from = blockPosition + 1;

    for (const part of splitReferences(text, known)) {
      const to = from + part.text.length;
      const marks = doc.nodeAt(from)?.marks ?? [];
      const startsMark = marks.length > 0 && doc.resolve(from).textOffset === 0;

      // In markdown the sign of a mark, such as `**`, stands before this reference, so it starts no word. Code takes text only.
      const readsAsText = startsMark || marks.some((mark) => mark.type.spec.code);

      if (part.reference !== null && !readsAsText) {
        tr.replaceWith(
          tr.mapping.map(from),
          tr.mapping.map(to),
          schema.node("reference", part.reference),
        );
      }

      from = to;
    }
  });

  editor.view.dispatch(tr.setMeta("preventUpdate", true).setMeta("addToHistory", false));
};

/** Checks whether the field holds a chip with this link, such as the chip of a pull request. */
const hasPullRequestChip = (editor: Editor, href: string) => {
  let found = false;
  editor.state.doc.descendants((node) => {
    if (node.type.name === "pullRequestChip" && node.attrs.href === href) {
      found = true;
    }
  });

  return found;
};

/** Finds the reference that the operator types at the caret, with its range in the document. */
const queryAt = (editor: Editor) => {
  const { $from, empty } = editor.state.selection;

  if (!empty) {
    return null;
  }

  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, CHIP_CHARACTER);
  const query = findReferenceQuery(before, before.length);

  if (query === null) {
    return null;
  }

  return { ...query, from: $from.start() + query.start, to: $from.pos };
};

/**
 * A text field that shows each skill or bot reference as a chip, and opens a picker when the
 * operator types `$` or `/` for a skill, or `@` for a bot. The composer sends on Enter and takes
 * files. A form field, such as the instructions, leaves those out: Enter makes a new line there.
 * The picker opens above the nearest positioned ancestor.
 */
export function ComposerField({
  botId,
  placeholder,
  label = placeholder,
  initialText,
  onTextChange,
  onEnter,
  onSubmit,
  onFiles,
  onBlur,
  onEscape,
  autoFocus = true,
  readOnly = false,
  caretMargin,
  className = "max-h-40 min-h-8 min-w-0 flex-1 overflow-y-auto caret-bubble-sent",
  pickerClassName,
  onTextResize,
  ref,
}: {
  botId: BotId;
  placeholder: string;
  label?: string;
  initialText: string;
  onTextChange: (text: string) => void;
  onEnter?: () => void;
  /** Runs on ⌘Enter or Ctrl+Enter, in a form field where Enter alone makes a new line. */
  onSubmit?: () => void;
  onFiles?: (files: FileList) => void;
  onBlur?: () => void;
  /** Runs on Escape when the picker is closed. The editor uses Escape itself otherwise. */
  onEscape?: () => void;
  /** Puts the caret at the end of the text when the field opens, or at its start for a long text that the operator reads first. */
  autoFocus?: boolean | "start";
  /** Shows the text with its formats and chips, but takes no input. The keyboard can still reach the text to scroll it. */
  readOnly?: boolean;
  /** The room in px that the editor keeps above and below the caret when it scrolls. The editor does not read CSS scroll padding. */
  caretMargin?: { readonly top: number; readonly bottom: number };
  className?: string;
  pickerClassName?: string;
  /** Gets the size of the text each time it changes, without the padding of the field. */
  onTextResize?: (size: DOMRectReadOnly) => void;
  ref?: Ref<ComposerFieldHandle>;
}) {
  const skills = useStore(client.skills(botId));
  const bots = useStore(client.bots);
  const projectId = bots.find((bot) => bot.id === botId)?.projectId ?? null;
  const projects = useStore(client.projects);
  const mentionable = mentionableBots(bots, projects, botId, projectId);
  const mentionedBots = botsByMention(bots, projects, projectId);
  const known = knownNames(
    skills.map((skill) => skill.name),
    mentionable.map(({ mention }) => mention),
  );

  const [query, setQuery] = useState<ReturnType<typeof queryAt>>(null);
  const [activeItem, setActiveItem] = useState(0);
  // Escape closes the picker for the reference that is open, not for the next one.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const pickerOpen = !readOnly && query !== null && query.from !== dismissedAt;

  const skillItems = skills.map((skill) => ({
    ...skill,
    id: skill.name,
    icon: <BoxIcon className="text-skill" />,
  }));
  const botItems = mentionable.map(({ bot, description, mention }) => ({
    id: bot.id,
    name: bot.name,
    description,
    mention,
    icon: <Character shape={bot.shape} color={bot.color} mood="idle" size={16} />,
  }));
  const pickerSource: ReadonlyArray<PickerItem> = query?.kind === "bot" ? botItems : skillItems;
  const matchingItems = pickerOpen
    ? matchItems(pickerSource, query.query).slice(0, MAX_LISTED_ITEMS)
    : [];

  // Opening a bot is to talk to it. A touch screen would open its keyboard over the thread, so it waits for a tap there.
  const opensFocused = !readOnly && autoFocus !== false && !matchMedia("(pointer: coarse)").matches;
  const openingCaret = autoFocus === "start" ? "start" : "end";

  // The editor takes the handlers and attributes of each render, but keeps its first extensions.
  const editor = useEditor({
    extensions: [
      FORMATS,
      Markdown,
      // The placeholder can change, so it reads the current one from the attributes. A read-only field shows it too, such as to say why it is read-only.
      Placeholder.configure({
        showOnlyWhenEditable: false,
        placeholder: ({ editor: current }) => {
          const { attributes } = current.options.editorProps;

          return typeof attributes === "object" ? (attributes["data-placeholder"] ?? "") : "";
        },
      }),
      ReferenceNode,
      PullRequestChipNode,
    ],
    content: toContent(initialText, known),
    autofocus: opensFocused && openingCaret,
    editable: !readOnly,
    editorProps: {
      ...(caretMargin !== undefined && {
        scrollMargin: { ...caretMargin, left: 5, right: 5 },
        scrollThreshold: { ...caretMargin, left: 0, right: 0 },
      }),
      attributes: {
        "aria-label": label,
        "aria-multiline": "true",
        ...(readOnly && { "aria-readonly": "true", tabindex: "0" }),
        "data-placeholder": placeholder,
        role: "textbox",
        class:
          "px-2.5 py-1.5 text-sm wrap-break-word whitespace-pre-wrap outline-none [&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_li_p]:my-0 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:my-1 [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-2 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&_hr]:my-2 [&_hr]:border-border [&_ul]:list-disc [&_ul]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]",
      },
      handleKeyDown: (_view, event) => handleKey(event),
      handlePaste: (_view, event) => {
        const files = event.clipboardData?.files;

        if (onFiles === undefined || files === undefined || files.length === 0) {
          return false;
        }

        onFiles(files);

        return true;
      },
      handleDrop: (_view, event) => {
        const files = event.dataTransfer?.files;

        if (onFiles === undefined || files === undefined || files.length === 0) {
          return false;
        }

        event.preventDefault();
        onFiles(files);

        return true;
      },
    },
    onCreate: ({ editor: created }) => {
      if (created.markdown !== undefined) {
        keepPlainText(created.markdown);
      }
    },
    onUpdate: ({ editor: updated }) => {
      onTextChange(updated.getMarkdown());
      setQuery(queryAt(updated));
      setActiveItem(0);
    },
    onSelectionUpdate: ({ editor: updated }) => setQuery(queryAt(updated)),
    onBlur: () => onBlur?.(),
  });

  // Skills load after the field opens, so a known reference in the first text becomes a chip once they are there.
  const knownKey = [
    ...skills.map((skill) => skill.name),
    ...mentionable.map(({ mention }) => mention),
  ].join("\n");

  useImperativeHandle(ref, () => ({
    clear: () => editor?.commands.clearContent(true),
    setText: (text) => editor?.commands.setContent(toContent(text, known), { emitUpdate: true }),
    focus: () => editor?.commands.focus("end"),
    insertText: (text) => {
      if (editor === null) {
        return;
      }

      const { from } = editor.state.selection;
      const before = editor.state.doc.textBetween(Math.max(0, from - 1), from, " ", " ");
      const spaced = before === "" || /\s$/.test(before) ? text : ` ${text}`;

      editor.chain().focus().insertContent({ type: "text", text: spaced }).run();
    },
    addPullRequestComment: ({ pull, lines, comment }) => {
      if (editor === null) {
        return;
      }

      // The first comment follows the pull request chip. Each later one starts on its own line.
      const startsEmpty = editor.isEmpty;
      const hasPull = hasPullRequestChip(editor, pull.href);

      // The pull request chip goes in once, at the start of the message.
      if (!hasPull) {
        editor.commands.insertContentAt(1, [
          { type: "pullRequestChip", attrs: { ...pull } },
          { type: "text", text: " " },
        ]);
      }

      editor
        .chain()
        .insertContentAt(editor.state.doc.content.size - 1, [
          ...(startsEmpty ? [] : [{ type: "hardBreak" }]),
          { type: "pullRequestChip", attrs: { ...lines } },
          { type: "text", text: ` ${comment}` },
        ])
        .focus("end")
        .run();
    },
  }));

  /** Puts the picked reference as a chip in place of what the operator typed, with a space after it. */
  const insertReference = (item: PickerItem) => {
    if (editor === null || query === null) {
      return;
    }

    editor
      .chain()
      .focus()
      .insertContentAt({ from: query.from, to: query.to }, [
        { type: "reference", attrs: { kind: query.kind, name: item.mention ?? item.name } },
        { type: "text", text: " " },
      ])
      .run();
  };

  /** Handles the keys of the picker, and Enter to send. Returns `true` for a key that it used. */
  const handleKey = (event: KeyboardEvent): boolean => {
    if (pickerOpen && matchingItems.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActiveItem((index) => (index + step + matchingItems.length) % matchingItems.length);

        return true;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        insertReference(matchingItems[activeItem] ?? matchingItems[0]!);

        return true;
      }
    }

    // Escape closes only the picker, not a dialog around the field.
    if (pickerOpen && event.key === "Escape") {
      event.stopPropagation();
      setDismissedAt(query.from);

      return true;
    }

    if (onEscape !== undefined && event.key === "Escape") {
      onEscape();

      return true;
    }

    if (event.key !== "Enter" || editor === null) {
      return false;
    }

    if (onSubmit !== undefined && (event.metaKey || event.ctrlKey)) {
      onSubmit();

      return true;
    }

    // In code, Enter makes a new line. Three Enters leave the code block, as the editor does on its own.
    if (editor.isActive("codeBlock")) {
      const { $from } = editor.state.selection;
      const lineStart = $from.parent.textContent.lastIndexOf("\n", $from.parentOffset - 1) + 1;
      const line = $from.parent.textContent.slice(lineStart, $from.parentOffset);

      // A closing fence on its own line ends the block, as it does in markdown.
      if (/^(?:```|~~~)$/.test(line) && $from.parentOffset === $from.parent.content.size) {
        return editor
          .chain()
          .deleteRange({ from: $from.pos - line.length - (lineStart > 0 ? 1 : 0), to: $from.pos })
          .exitCode()
          .run();
      }

      return event.shiftKey ? editor.commands.newlineInCode() : false;
    }

    /**
     * A line that holds only a fence, such as ``` or ```ts, starts a code block. The editor's own rule
     * needs a typed space after it. Only a top-level line converts, because markdown cannot write a
     * code block inside a list or a quote.
     */
    const { $from } = editor.state.selection;
    const fence = CODE_FENCE.exec($from.parent.textContent);
    if (
      fence !== null &&
      $from.parent.type.name === "paragraph" &&
      $from.depth === 1 &&
      $from.parentOffset === $from.parent.content.size
    ) {
      return editor
        .chain()
        .deleteRange({ from: $from.start(), to: $from.end() })
        .setCodeBlock(fence[1] ? { language: fence[1] } : undefined)
        .run();
    }

    // Shift+Enter in a list starts the next item, or leaves the list from an empty one.
    if (event.shiftKey && editor.isActive("listItem")) {
      return editor.commands.splitListItem("listItem") || editor.commands.liftListItem("listItem");
    }

    // Shift+Enter on an empty line of a quote leaves the quote. On a line with text it continues the quote.
    if (
      event.shiftKey &&
      editor.isActive("blockquote") &&
      editor.state.selection.$from.parent.content.size === 0
    ) {
      return editor.commands.lift("blockquote");
    }

    // Elsewhere it starts a new line as its own block, so that `1. ` or `- ` there can start a list.
    if (event.shiftKey) {
      return editor.commands.splitBlock();
    }

    // Enter alone sends, in a field that sends.
    if (onEnter === undefined) {
      return false;
    }

    onEnter();

    return true;
  };

  return (
    <>
      <ReferencePicker
        open={pickerOpen}
        label={query?.kind === "bot" ? "Bots" : "Skills"}
        items={matchingItems}
        activeIndex={activeItem}
        emptyText={emptyPickerText(query?.kind ?? "skill", skills.length === 0)}
        onPick={insertReference}
        onHover={setActiveItem}
        className={pickerClassName}
      />
      <MentionedBots value={mentionedBots}>
        <EditorContent editor={editor} className={className} />
      </MentionedBots>
      {/* useEditor can swap its editor for a new one after the field mounts, so each editor gets its own run. */}
      {editor !== null && (
        <KnownReferences
          key={`${editor.instanceId}:${knownKey}`}
          editor={editor}
          known={known}
          keepsCaret={readOnly || autoFocus === "start"}
        />
      )}
      {editor !== null && onTextResize !== undefined && (
        <TextResize key={editor.instanceId} editor={editor} onResize={onTextResize} />
      )}
    </>
  );
}

/** Turns the known references in the text into chips. The field keys it by the known names, so it runs again when they change. */
function KnownReferences({
  editor,
  known,
  keepsCaret,
}: {
  editor: Editor;
  known: KnownNames;
  keepsCaret: boolean;
}) {
  useMountEffect(() => {
    // useEditor destroys an editor that does not mount within a moment of its render, such as in a pane that loads late, and makes a new one.
    if (editor.isDestroyed) {
      return;
    }

    // A field that opens at its start, or that only shows its text, must not move, so only the references change there.
    if (keepsCaret) {
      chipKnownReferences(editor, known);

      return;
    }

    // The field is focused when it opens. A caret inside the text means the operator edits it, so the text stays as it is.
    const atEnd = editor.state.selection.to === editor.state.doc.content.size - 1;
    if (editor.isFocused && !atEnd) {
      return;
    }

    editor.commands.setContent(toContent(editor.getMarkdown(), known), { emitUpdate: false });
    if (editor.isFocused) {
      editor.commands.focus("end");
    }
  });

  return null;
}

/** Reports the size of the editor's text. The field keys it by the editor, so a new editor gets its own observer. */
function TextResize({
  editor,
  onResize,
}: {
  editor: Editor;
  onResize: (size: DOMRectReadOnly) => void;
}) {
  useMountEffect(() => {
    // A destroyed editor has no text to measure. The editor that replaces it mounts its own observer.
    if (editor.isDestroyed) {
      return;
    }

    const observer = new ResizeObserver(([text]) => onResize(text!.contentRect));
    observer.observe(editor.view.dom);

    return () => observer.disconnect();
  });

  return null;
}

/** Builds the text that the picker shows when nothing matches. A new bot lists its skills a moment after it opens. */
const emptyPickerText = (kind: ReferenceKind, noSkillsYet: boolean) => {
  if (kind === "bot") {
    return "No bot matches.";
  }

  return noSkillsYet ? "Loading the skills…" : "No skill matches.";
};
