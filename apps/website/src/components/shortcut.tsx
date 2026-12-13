import { Kbd, KbdGroup } from "@/components/ui/kbd";

/** Matches a keyboard shortcut as the docs write it, such as `⌘N`, `Ctrl+Shift+K` or `Enter`. */
const SHORTCUT = /^(?:[⌘⌥⇧⌃]+\w+|(?:Ctrl|Shift|Alt|Cmd|Option)(?:\+\w+)+|Enter|Esc|Tab)$/;

/** Matches one key of a shortcut: a modifier symbol, or the text between plus signs. */
const KEY = /[⌘⌥⇧⌃]|[^+⌘⌥⇧⌃]+/g;

/** Checks whether inline code in the docs is a keyboard shortcut and not a command or a path. */
export function isShortcut(text: string) {
  return SHORTCUT.test(text);
}

/** Renders a keyboard shortcut with one key cap for each key. */
export function Shortcut({ keys }: { keys: string }) {
  return (
    <KbdGroup className="align-[0.1em]">
      {keys.match(KEY)?.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}
