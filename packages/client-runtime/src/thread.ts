import type { BotId, Message, ThreadEvent, ThreadLiveState } from "@clots/contracts";

export interface ThreadState {
  readonly messages: ReadonlyArray<Message>;
  readonly live: ThreadLiveState;
  /** The replay cursor. A new subscription asks for the messages after this sequence. */
  readonly lastSequence: number;
  /** Is `false` until the server sent the live state, which follows the replay. */
  readonly synced: boolean;
  /**
   * The last message of the replay of the current subscription. Later messages arrived live. It is
   * infinite while a replay runs, because every message then is a missed one.
   */
  readonly replayedThrough: number;
}

/** Tells the thread that a new subscription starts, so the messages before its live state are a replay. */
export type ThreadUpdate = ThreadEvent | { readonly _tag: "Subscribed" };

export const emptyThread: ThreadState = {
  messages: [],
  live: { status: "idle", steps: [], approvals: [], handoff: null, loginRequest: null, tasks: [] },
  lastSequence: 0,
  synced: false,
  replayedThrough: Number.POSITIVE_INFINITY,
};

/**
 * How old a cache can be for a thread to resume from it. The server sends each message after the
 * resume point without a limit, so an old cache of a busy bot would download much more than the one
 * page that a thread without messages gets.
 */
export const SEED_MAX_AGE_MS = 60 * 60_000;

/**
 * Checks whether a cached entry has the shape of a stored message of `botId` with a valid positive
 * sequence greater than `previousSequence`. Rejects corrupted or cross-bot cache entries.
 */
const isValidCachedMessage = (
  entry: unknown,
  botId: BotId,
  previousSequence: number,
): entry is Message => {
  if (typeof entry !== "object" || entry === null) {
    return false;
  }

  const candidate = entry as Partial<Message>;

  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    candidate.botId === botId &&
    typeof candidate.sequence === "number" &&
    Number.isSafeInteger(candidate.sequence) &&
    candidate.sequence > previousSequence &&
    typeof candidate.role === "string" &&
    typeof candidate.text === "string" &&
    typeof candidate.createdAt === "number" &&
    Number.isFinite(candidate.createdAt) &&
    Array.isArray(candidate.attachments) &&
    Array.isArray(candidate.steps)
  );
};

/**
 * Seeds an unsynced thread store from cached messages so the first `SubscribeThread` resumes from
 * `lastSequence` instead of re-downloading the latest page. Leaves already-synced or non-empty
 * threads untouched, and rejects caches without strictly ascending valid positive sequences.
 * `cachedAt` is the time at which the cache was current with the server. A cache older than
 * `SEED_MAX_AGE_MS` at `now` is rejected, so the thread loads one page as a thread without a cache does.
 */
export const seedThreadState = (
  state: ThreadState,
  botId: BotId,
  cached: ReadonlyArray<Message>,
  cachedAt: number,
  now: number,
): ThreadState => {
  if (state.synced || state.lastSequence > 0 || state.messages.length > 0) {
    return state;
  }

  // A resume from an old cache has no limit on the messages that the server sends back.
  if (!(now - cachedAt <= SEED_MAX_AGE_MS)) {
    return state;
  }

  if (!Array.isArray(cached) || cached.length === 0) {
    return state;
  }

  let previousSequence = 0;
  for (const entry of cached) {
    if (!isValidCachedMessage(entry, botId, previousSequence)) {
      return state;
    }

    previousSequence = entry.sequence;
  }

  return {
    ...state,
    messages: [...cached],
    lastSequence: previousSequence,
  };
};

/** Applies one server event, or the start of a subscription, to the thread state. */
export const applyThreadEvent = (state: ThreadState, event: ThreadUpdate): ThreadState => {
  if (event._tag === "Subscribed") {
    return { ...state, replayedThrough: Number.POSITIVE_INFINITY };
  }

  // The first live state of a subscription ends its replay. Later live states do not move the end.
  if (event._tag === "Live") {
    const replayedThrough =
      state.replayedThrough === Number.POSITIVE_INFINITY
        ? state.lastSequence
        : state.replayedThrough;

    return { ...state, live: event.state, synced: true, replayedThrough };
  }

  // A resumed subscription can replay a message that this client already has.
  if (event.message.sequence <= state.lastSequence) {
    return state;
  }

  return {
    ...state,
    messages: [...state.messages, event.message],
    lastSequence: event.message.sequence,
  };
};

/**
 * Finds the messages that the operator sent and the server has not stored yet. The stored copy has
 * the id of the sent message, so it takes the sent message's place in the render in which it arrives.
 */
export const unconfirmedMessages = <T extends { readonly id: string }>(
  sent: ReadonlyArray<T>,
  messages: ReadonlyArray<Message>,
): ReadonlyArray<T> => {
  if (sent.length === 0) {
    return sent;
  }

  const stored = new Set(messages.map((message) => message.id));

  return sent.filter((message) => !stored.has(message.id));
};

/** What became of a message of the operator: on its way, stored by the server, or taken by the bot. */
export type Receipt = "sending" | "delivered" | "seen";

/**
 * Finds the newest message of the operator and what became of it. An idle bot takes a message at
 * once. A bot in the middle of a turn takes it at its next step, which shows only when the bot
 * writes something after the message or ends the turn.
 */
export const newestReceipt = (
  messages: ReadonlyArray<Pick<Message, "id" | "role">>,
  status: ThreadState["live"]["status"],
  sending: ReadonlySet<string>,
  /** The messages that the operator sent while the bot was in the middle of a turn. */
  sentMidTurn: ReadonlySet<string>,
): { readonly messageId: string; readonly receipt: Receipt } | undefined => {
  const index = messages.findLastIndex((message) => message.role === "user");
  const newest = messages[index];
  if (newest === undefined) {
    return undefined;
  }

  if (sending.has(newest.id)) {
    return { messageId: newest.id, receipt: "sending" };
  }

  const botWroteAfter = messages
    .slice(index + 1)
    .some((message) => message.role === "assistant" || message.role === "trace");
  const waitsForNextStep = sentMidTurn.has(newest.id) && status !== "idle" && !botWroteAfter;

  return { messageId: newest.id, receipt: waitsForNextStep ? "delivered" : "seen" };
};
