import {
  ClotsRpcs,
  replyTargetOf,
  type Bot,
  type BotId,
  type BotSummary,
  type Message,
  type ThreadEvent,
} from "@clots/contracts";
import { expect, test } from "bun:test";
import { Effect, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { TestClock } from "effect/testing";

import { makeDemo } from "./demo.ts";
import { DEMO_PULL_REQUEST } from "./pull-request.ts";
import { makeSeed, RELEASE_BOT, type DemoState } from "./seed.ts";

const LEAD = "demo-lead" as BotId;
const ENGINEER = "demo-engineer" as BotId;
const SCOUT = "demo-scout" as BotId;

/** A Tuesday, one hour before the morning routine of the seed. */
const EIGHT_OCLOCK = Date.UTC(2026, 11, 22, 8);

const makeClient = RpcTest.makeClient(ClotsRpcs);

interface Visit {
  readonly rpc: Effect.Success<typeof makeClient>;
  readonly state: DemoState;
  readonly runDueRoutines: Effect.Effect<void>;
  readonly bots: Effect.Effect<ReadonlyArray<BotSummary>>;
  /** Sends a message and waits until the scripted turn is over. */
  readonly say: (botId: BotId, text: string, replyToId?: string) => Effect.Effect<Message>;
}

/** Runs a test as a visitor who just arrived, with a clock that the test moves. */
const visit = <E>(run: (visit: Visit) => Effect.Effect<void, E>) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(EIGHT_OCLOCK);
    const state = makeSeed(EIGHT_OCLOCK, "UTC");
    const demo = yield* makeDemo({ state, timeZone: "UTC", onChange: () => {} });

    yield* Effect.gen(function* () {
      const rpc = yield* makeClient;
      const say: Visit["say"] = (botId, text, replyToId) =>
        Effect.gen(function* () {
          const messageId = crypto.randomUUID();
          yield* rpc.SendMessage({
            botId,
            messageId,
            text,
            attachments: [],
            ...(replyToId === undefined ? {} : { replyToId }),
          });
          yield* TestClock.adjust("10 seconds");

          return state.messages[botId]!.find((message) => message.id === messageId)!;
        }).pipe(Effect.orDie);
      const bots = rpc.WatchBots().pipe(
        Stream.runHead,
        Effect.map((first) => (first._tag === "Some" ? first.value : [])),
        Effect.orDie,
      );

      yield* run({ rpc, state, runDueRoutines: demo.runDueRoutines, bots, say });
    }).pipe(Effect.provide(ClotsRpcs.toLayer(demo.handlers)));
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise);

const lastText = (state: DemoState, botId: BotId) => state.messages[botId]?.at(-1)?.text;

test("a bot answers a message and says that it is a demo", () =>
  visit(({ state, say, bots }) =>
    Effect.gen(function* () {
      yield* say(LEAD, "Please write a poem");

      expect(lastText(state, LEAD)).toContain("This is a demo");
      expect((yield* bots).find((bot) => bot.id === LEAD)?.status).toBe("idle");
    }),
  ));

test("a thread sends its messages and then follows a turn", () =>
  visit(({ rpc, say }) =>
    Effect.gen(function* () {
      const events: Array<ThreadEvent> = [];
      yield* rpc.SubscribeThread({ botId: LEAD, afterSequence: 0 }).pipe(
        Stream.runForEach((event) => Effect.sync(() => events.push(event))),
        Effect.forkScoped,
      );
      yield* TestClock.adjust("1 second");
      expect(events.map((event) => event._tag)).toEqual(["Message", "Message", "Message", "Live"]);

      yield* say(LEAD, "Show me a pull request");
      const statuses = events.flatMap((event) => (event._tag === "Live" ? event.state.status : []));
      expect(statuses).toContain("working");
      expect(statuses.at(-1)).toBe("idle");
    }).pipe(Effect.scoped),
  ));

test("a reply carries its quote", () =>
  visit(({ state, say }) =>
    Effect.gen(function* () {
      const original = state.messages[SCOUT]!.at(-1)!;
      const reply = yield* say(SCOUT, "Book the first one", original.id);

      expect(reply.replyTo).toEqual(replyTargetOf(original));
    }),
  ));

test("the search finds a message by the start of a word", () =>
  visit(({ rpc }) =>
    Effect.gen(function* () {
      const found = yield* rpc.SearchMessages({ query: "LUN", limit: 20 });

      expect(found.map((result) => result.botId)).toEqual([SCOUT]);
    }),
  ));

test("the answer to an approval goes on, and a message sent meanwhile gets its answer too", () =>
  visit(({ rpc, state, bots }) =>
    Effect.gen(function* () {
      expect((yield* bots).find((bot) => bot.id === RELEASE_BOT)?.status).toBe("waiting");

      yield* rpc.ResolveApproval({
        botId: RELEASE_BOT,
        approvalId: state.approvals[RELEASE_BOT]!.id,
        decision: "allow",
      });
      yield* rpc.SendMessage({
        botId: RELEASE_BOT,
        messageId: crypto.randomUUID(),
        text: "hello",
        attachments: [],
      });
      yield* TestClock.adjust("20 seconds");

      const texts = state.messages[RELEASE_BOT]!.slice(-3).map((message) => message.text);
      expect(texts[1]).toContain("Version 2.4.0 is out");
      expect(texts[2]).toContain("Hello!");
      expect((yield* bots).find((bot) => bot.id === RELEASE_BOT)?.status).toBe("idle");
    }),
  ));

test("Stop ends a turn, and does nothing for a bot that rests", () =>
  visit(({ rpc, state }) =>
    Effect.gen(function* () {
      const before = state.messages[LEAD]!.length;
      yield* rpc.InterruptBot({ botId: LEAD });
      expect(state.messages[LEAD]).toHaveLength(before);

      yield* rpc.SendMessage({
        botId: LEAD,
        messageId: crypto.randomUUID(),
        text: "hello",
        attachments: [],
      });
      yield* rpc.InterruptBot({ botId: LEAD });
      yield* TestClock.adjust("20 seconds");
      expect(lastText(state, LEAD)).toBe("Stopped.");
    }),
  ));

test("a finished turn marks a bot unread, unless it is muted or open", () =>
  visit(({ rpc, say, bots }) =>
    Effect.gen(function* () {
      yield* rpc.ViewBot({ botId: LEAD }).pipe(Stream.runDrain, Effect.forkScoped);
      yield* TestClock.adjust("1 second");
      yield* say(LEAD, "hello");
      yield* say(SCOUT, "hello");
      yield* say(RELEASE_BOT, "hello");

      const unread = (yield* bots).filter((bot) => bot.unread).map((bot) => bot.id);
      expect(unread).toEqual([ENGINEER, RELEASE_BOT]);
    }).pipe(Effect.scoped),
  ));

test("a reorder moves only the given bots", () =>
  visit(({ rpc, bots }) =>
    Effect.gen(function* () {
      const before = (yield* bots).map((bot) => bot.id);
      yield* rpc.ReorderBots({ botIds: [RELEASE_BOT, ENGINEER] });

      const [lead, , clone, , scout] = before;
      expect((yield* bots).map((bot) => bot.id)).toEqual([
        lead!,
        RELEASE_BOT,
        clone!,
        ENGINEER,
        scout!,
      ]);
    }),
  ));

test("a new bot and project work, and a deleted bot takes its clones along", () =>
  visit(({ rpc, state, say, bots }) =>
    Effect.gen(function* () {
      const project = yield* rpc.CreateProject({ name: "Site", directory: null });
      const bot: Bot = yield* rpc.CreateBot({
        name: "Writer",
        instructions: "",
        color: "blue",
        shape: "drop",
        projectId: project.id,
      });
      yield* say(bot.id, "hello");
      expect(lastText(state, bot.id)).toContain("Hello!");

      yield* rpc.DeleteBot({ botId: ENGINEER });
      expect((yield* bots).map((each) => each.name)).toEqual([
        "Lead",
        "Release",
        "Scout",
        "Writer",
      ]);
    }),
  ));

test("the morning routine runs once when its time comes", () =>
  visit(({ state, runDueRoutines }) =>
    Effect.gen(function* () {
      const before = state.messages[SCOUT]!.length;
      yield* runDueRoutines;
      expect(state.messages[SCOUT]).toHaveLength(before);

      yield* TestClock.adjust("1 hour");
      yield* runDueRoutines;
      yield* runDueRoutines;
      yield* TestClock.adjust("10 seconds");
      expect(state.messages[SCOUT]!.slice(before).map((message) => message.role)).toEqual([
        "routine",
        "assistant",
      ]);
    }),
  ));

test("a review changes the pull request of the demo, and another one is refused", () =>
  visit(({ rpc }) =>
    Effect.gen(function* () {
      const pullRequest = yield* rpc.ReviewPullRequest({
        ref: DEMO_PULL_REQUEST,
        event: "approve",
        body: "Good work",
      });
      expect(JSON.stringify(pullRequest)).toContain("Good work");

      const error = yield* Effect.flip(
        rpc.GetPullRequest({ ref: { ...DEMO_PULL_REQUEST, number: 1 } }),
      );
      expect(error._tag).toBe("GitHubError");
    }),
  ));
