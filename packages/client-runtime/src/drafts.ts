import type { BotId } from "@clots/contracts";

import { pullRequestChipOf } from "./pull-requests.ts";
import type { Store } from "./store.ts";

/** The storage key prefix of the unsent text of each bot, so that a draft survives a restart. */
export const DRAFT_KEY_PREFIX = "clots.draft.";

/** A message that the operator started for a bot and did not send yet. */
export interface Draft {
  readonly text: string;
  /** The files wait in the composer of this window only, because a file cannot go in storage. */
  readonly fileCount: number;
}

/** The part of the storage of the platform that the drafts use. */
export interface DraftStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The store of the unsent drafts of all bots. */
export type DraftStore = Store<ReadonlyMap<BotId, Draft>> & {
  set(update: (current: ReadonlyMap<BotId, Draft>) => ReadonlyMap<BotId, Draft>): void;
};

/** Reads the saved draft texts of all bots. A blocked storage gives no drafts. */
export function readSavedDrafts(storage: () => DraftStorage): ReadonlyMap<BotId, Draft> {
  const saved = new Map<BotId, Draft>();

  try {
    const stored = storage();

    for (let index = 0; index < stored.length; index++) {
      const key = stored.key(index);
      if (key?.startsWith(DRAFT_KEY_PREFIX)) {
        saved.set(key.slice(DRAFT_KEY_PREFIX.length) as BotId, {
          text: stored.getItem(key) ?? "",
          fileCount: 0,
        });
      }
    }
  } catch {
    // The drafts of this window still work. They only do not survive a restart.
  }

  return saved;
}

/** Tells whether a draft has anything to send. */
export const hasContent = (draft: Draft | undefined): draft is Draft =>
  draft !== undefined && (draft.text.trim() !== "" || draft.fileCount > 0);

/** Matches a markdown link, which the draft line shows by its text, such as a pull request chip. */
const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Describes a draft in one line, for example "can you also check · 2 files". */
export function describeDraft({ text, fileCount }: Draft) {
  const files = fileCount === 1 ? "1 file" : `${fileCount} files`;
  // A chip shows as it does in the field, so a lines chip names only its file.
  const shownText = text
    .trim()
    .replace(
      MARKDOWN_LINK,
      (_link, label: string, href: string) => pullRequestChipOf(label, href)?.label ?? label,
    );

  if (shownText === "") {
    return files;
  }

  return fileCount > 0 ? `${shownText} · ${files}` : shownText;
}

/** Keeps the draft of a bot, or forgets it when it is empty. A blocked storage only loses the text at a restart. */
export function saveDraftTo(
  drafts: DraftStore,
  storage: () => DraftStorage,
  botId: BotId,
  draft: Draft,
) {
  const current = drafts.get().get(botId);

  if (current?.text === draft.text && current.fileCount === draft.fileCount) {
    return;
  }

  drafts.set((all) => {
    const next = new Map(all);
    if (hasContent(draft)) {
      next.set(botId, draft);
    } else {
      next.delete(botId);
    }

    return next;
  });

  try {
    if (draft.text === "") {
      storage().removeItem(DRAFT_KEY_PREFIX + botId);
    } else {
      storage().setItem(DRAFT_KEY_PREFIX + botId, draft.text);
    }
  } catch {
    // The draft still lives in this window until a restart.
  }
}
