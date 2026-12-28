import {
  BotNotFound,
  CloneIsReadOnly,
  ClotsRpcs,
  InvalidCron,
  InvalidSkill,
  LinkFailed,
  LoginCopyFailed,
  MAX_UPLOAD_BYTES,
  plainLine,
  replyTargetOf,
  UpdateFailed,
  type Attachment,
  type Bot,
  type BotId,
  type BotSummary,
  type Message,
  type MessageRole,
  type PendingApproval,
  type PullRequest,
  type PullRequestRef,
  type RoutinePlace,
  type Schedule,
  type ThreadEvent,
  type ThreadLiveState,
  type TraceStep,
  type Upload,
} from "@clots/contracts";
import { Clock, Effect, Fiber, PubSub, Stream } from "effect";

import {
  requireDemoPullRequest,
  REVIEWER_CANDIDATES,
  summaryOf,
  withComment,
  withResolvedThread,
  withReview,
  withReviewer,
  withThreadReply,
  withViewedFile,
} from "./pull-request.ts";
import { turnFor, type Turn } from "./replies.ts";
import { nextRunAt } from "./routines.ts";
import { releaseApproval, type DemoBot, type DemoState } from "./seed.ts";

/** The version that the app shows for this server. The server never offers an update. */
const VERSION = "demo";

/** The most messages of one thread, bots, projects and routines. Nobody can fill the memory of the demo. */
const MAX_MESSAGES = 100;
const MAX_ITEMS = 25;

/** The most characters of a text that the visitor sends. */
const MAX_TEXT = 4000;

/** The messages of one page of a thread. */
const PAGE_SIZE = 50;

/** The most bytes of the files of one visitor. The oldest files go first. */
const MAX_FILE_BYTES = 2 * MAX_UPLOAD_BYTES;

/** How long a bot thinks before its first tool call, and how long each tool call takes. */
const THINKING = "900 millis";
const STEP = "1300 millis";

/** A skill name that Claude Code takes as a folder name. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const IDLE: ThreadLiveState = {
  status: "idle",
  steps: [],
  approvals: [],
  handoff: null,
  loginRequest: null,
  tasks: [],
};

/** A file that the visitor sent. It stays in memory only, so it goes away with the visit. */
interface StoredFile {
  readonly mediaType: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** What the demo needs from the object that runs it. */
export interface DemoOptions {
  readonly state: DemoState;
  readonly timeZone: string;
  /** Runs after each change, so the object can store the state. */
  readonly onChange: () => void;
}

/**
 * Makes a clots server that answers each call from scripted data. It has no Claude, no shell and no
 * access to another service. `handlers` answers the calls of `ClotsRpcs`, so a new call in the
 * contracts fails the typecheck here until the demo has an answer for it.
 */
export const makeDemo = ({ state, timeZone, onChange }: DemoOptions) =>
  Effect.gen(function* () {
    const threadEvents = yield* PubSub.unbounded<{ botId: BotId; event: ThreadEvent }>();
    const changes = yield* PubSub.unbounded<void>();

    /** The work and the views of each bot. They end with the visit, so the state leaves them out. */
    const steps = new Map<BotId, ReadonlyArray<TraceStep> | undefined>();
    const turns = new Map<BotId, Fiber.Fiber<void>>();
    const waitingTurns = new Map<BotId, Array<() => Turn>>();
    const viewers = new Map<BotId, number>();
    const turnEndedAt = new Map<BotId, number>();
    const files = new Map<string, StoredFile>();

    const changed = Effect.suspend(() => {
      onChange();

      return PubSub.publish(changes, undefined);
    });

    /** Sends the current value of a list, and again after each change of it. */
    const watch = <A>(read: () => A) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(changes);

          return Stream.concat(
            Stream.sync(read),
            Stream.fromSubscription(subscription).pipe(Stream.map(read)),
          ).pipe(
            Stream.changesWith((before, after) => JSON.stringify(before) === JSON.stringify(after)),
          );
        }),
      );

    const findBot = (botId: BotId): Effect.Effect<DemoBot, BotNotFound> => {
      const bot = state.bots.find((each) => each.id === botId);

      return bot === undefined ? Effect.fail(new BotNotFound({ botId })) : Effect.succeed(bot);
    };

    /** Finds a bot whose settings can change. A clone follows its bot. */
    const findOriginal = (botId: BotId) =>
      findBot(botId).pipe(
        Effect.flatMap((bot) =>
          bot.clonedFrom === null
            ? Effect.succeed(bot)
            : Effect.fail(new CloneIsReadOnly({ botId })),
        ),
      );

    const familyOf = (botId: BotId) =>
      state.bots.filter((bot) => bot.id === botId || bot.clonedFrom === botId);

    const updateBots = (
      botIds: ReadonlyArray<BotId>,
      update: (bot: DemoBot) => Partial<DemoBot>,
    ) => {
      state.bots = state.bots.map((bot) =>
        botIds.includes(bot.id) ? { ...bot, ...update(bot) } : bot,
      );

      return changed;
    };

    const requireRoom = (count: number) =>
      count < MAX_ITEMS
        ? Effect.void
        : Effect.die(new Error(`The demo holds at most ${MAX_ITEMS} of these.`));

    const addBot = (bot: DemoBot) =>
      requireRoom(state.bots.length).pipe(
        Effect.andThen(
          Effect.suspend(() => {
            state.bots = [...state.bots, bot];
            state.messages[bot.id] = [];

            return changed;
          }),
        ),
        Effect.as(bot),
      );

    const newBot = (
      fields: Pick<Bot, "name" | "instructions" | "color" | "shape"> & Partial<DemoBot>,
      now: number,
    ): DemoBot => ({
      model: "opus",
      projectId: null,
      clonedFrom: null,
      unread: false,
      pinned: false,
      muted: false,
      ...fields,
      id: crypto.randomUUID() as BotId,
      createdAt: now,
    });

    const liveOf = (botId: BotId): ThreadLiveState => {
      const approval = state.approvals[botId];
      const running = steps.get(botId);
      if (approval !== undefined) {
        return { ...IDLE, status: "waiting", approvals: [approval] };
      }

      return running === undefined ? IDLE : { ...IDLE, status: "working", steps: running };
    };

    const publishLive = (botId: BotId) =>
      PubSub.publish(threadEvents, {
        botId,
        event: { _tag: "Live", state: liveOf(botId) },
      }).pipe(Effect.andThen(changed));

    const saveFile = ({ name, mediaType, data }: Upload): Attachment => {
      const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
      const id = crypto.randomUUID();
      files.set(id, { mediaType, bytes });

      let total = [...files.values()].reduce((sum, file) => sum + file.bytes.length, 0);
      for (const [oldId, file] of files) {
        if (total <= MAX_FILE_BYTES) {
          break;
        }

        files.delete(oldId);
        total -= file.bytes.length;
      }

      return { id, name, mediaType, size: bytes.length };
    };

    const setSteps = (botId: BotId, running: ReadonlyArray<TraceStep> | undefined) => {
      steps.set(botId, running);

      return publishLive(botId);
    };

    const setApproval = (botId: BotId, approval: PendingApproval | undefined) => {
      if (approval === undefined) {
        delete state.approvals[botId];
      } else {
        state.approvals[botId] = approval;
      }

      return publishLive(botId);
    };

    const addMessage = (
      botId: BotId,
      role: MessageRole,
      text: string,
      extra: Partial<Pick<Message, "id" | "attachments" | "replyTo">> = {},
    ) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const thread = state.messages[botId] ?? [];
        const message: Message = {
          id: crypto.randomUUID(),
          attachments: [],
          ...extra,
          botId,
          // A client asks for the messages after its last one. The clock keeps that true when a visitor comes back to a new demo.
          sequence: Math.max(now, (thread.at(-1)?.sequence ?? 0) + 1),
          role,
          text,
          steps: [],
          createdAt: now,
        };
        state.messages[botId] = [...thread, message].slice(-MAX_MESSAGES);
        yield* PubSub.publish(threadEvents, { botId, event: { _tag: "Message", message } });
        yield* changed;

        return message;
      });

    /** Ends a turn. A bot that nobody looks at turns unread, unless it is muted. */
    const endTurn = (botId: BotId) =>
      Effect.gen(function* () {
        turnEndedAt.set(botId, yield* Clock.currentTimeMillis);
        steps.delete(botId);

        if ((viewers.get(botId) ?? 0) === 0) {
          yield* updateBots([botId], (bot) => ({ unread: bot.unread || !bot.muted }));
        }

        yield* publishLive(botId);
      });

    const play = (botId: BotId, turn: Turn) =>
      Effect.gen(function* () {
        // A new turn takes the place of an open question.
        delete state.approvals[botId];
        yield* setSteps(botId, []);
        yield* Effect.sleep(THINKING);

        for (const { title, kind } of turn.steps) {
          yield* setSteps(botId, [{ id: crypto.randomUUID(), title, kind, status: "running" }]);
          yield* Effect.sleep(STEP);
        }

        yield* addMessage(botId, "assistant", turn.reply);

        if (turn.asksApproval) {
          yield* setApproval(botId, releaseApproval());
        }
      });

    /** Plays a turn in the background, after the turns that the bot already has to do. */
    const enqueue = (botId: BotId, turn: () => Turn) =>
      Effect.gen(function* () {
        const queue = waitingTurns.get(botId) ?? [];
        waitingTurns.set(botId, queue);
        queue.push(turn);

        if (turns.has(botId)) {
          return;
        }

        const fiber = yield* Effect.gen(function* () {
          for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
            yield* play(botId, next());
          }

          yield* endTurn(botId);
          turns.delete(botId);
        }).pipe(Effect.forkDetach);
        turns.set(botId, fiber);
      });

    const answer = (botId: BotId, message: Message) =>
      enqueue(botId, () => {
        const answered = (state.messages[botId] ?? []).filter((each) => each.role === "assistant");

        return turnFor(message, answered.length);
      });

    const stopTurn = (botId: BotId) =>
      Effect.gen(function* () {
        const turn = turns.get(botId);
        if (turn === undefined && state.approvals[botId] === undefined) {
          return;
        }

        waitingTurns.delete(botId);
        turns.delete(botId);
        delete state.approvals[botId];

        if (turn !== undefined) {
          yield* Fiber.interrupt(turn);
        }

        yield* addMessage(botId, "assistant", "Stopped.");
        yield* endTurn(botId);
      });

    const scheduleAt = (cron: string) =>
      Effect.gen(function* () {
        const next = nextRunAt(cron, yield* Clock.currentTimeMillis, timeZone);

        return next === undefined ? yield* new InvalidCron({ cron }) : next;
      });

    const updateSchedule = (id: string, update: Partial<Schedule>) => {
      state.schedules = state.schedules.map((schedule) =>
        schedule.id === id ? { ...schedule, ...update } : schedule,
      );

      return changed;
    };

    /** Finds the bot that runs a routine: its owner, or a clone that the first run makes. */
    const runnerOf = (schedule: Schedule, owner: DemoBot) =>
      Effect.gen(function* () {
        const runner = state.bots.find((bot) => bot.id === schedule.runnerId);
        if (schedule.place === "here" || runner !== undefined) {
          return runner ?? owner;
        }

        const now = yield* Clock.currentTimeMillis;
        const { name, instructions, color, shape, model, projectId } = owner;
        const clone = yield* addBot(
          newBot(
            {
              name: `${name} routine`,
              instructions,
              color,
              shape,
              model,
              projectId,
              clonedFrom: owner.id,
            },
            now,
          ),
        );
        yield* updateSchedule(schedule.id, { runnerId: clone.id });

        return clone;
      });

    /** Runs the routines whose time passed. The object calls it while the visitor is connected. */
    const runDueRoutines = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const due = state.schedules.filter((each) => !each.paused && each.nextRunAt <= now);

      for (const schedule of due) {
        yield* updateSchedule(schedule.id, {
          nextRunAt: nextRunAt(schedule.cron, now, timeZone) ?? now,
        });
        const owner = state.bots.find((bot) => bot.id === schedule.botId);

        if (owner !== undefined) {
          const runner = yield* runnerOf(schedule, owner);
          yield* answer(runner.id, yield* addMessage(runner.id, "routine", schedule.prompt));
        }
      }
    });

    const summaryOfBot = (bot: DemoBot): BotSummary => {
      const live = liveOf(bot.id);
      const last = state.messages[bot.id]?.at(-1);
      const ended = turnEndedAt.get(bot.id);
      const statusLines = {
        idle: plainLine(last?.text || last?.attachments[0]?.name || "No messages yet").slice(
          0,
          300,
        ),
        working: live.steps.at(-1)?.title ?? "Working…",
        waiting: "Needs you",
      };

      return {
        ...bot,
        status: live.status,
        statusLine: statusLines[live.status],
        lastMessageAt: last?.createdAt ?? null,
        ...(ended === undefined ? {} : { turnEndedAt: ended }),
      };
    };

    /** Finds the messages that hold each word of the query as the start of a word, newest first. */
    const search = (query: string, limit: number) => {
      const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      if (words.length === 0) {
        return [];
      }

      return Object.values(state.messages)
        .flat()
        .filter((message) => {
          const found = message.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

          return words.every((word) => found.some((each) => each.startsWith(word)));
        })
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map(({ botId, id, sequence, text, createdAt }) => ({
          botId,
          messageId: id,
          sequence,
          text,
          createdAt,
        }));
    };

    /** Changes the pull request and gives it back, as GitHub does after each action. */
    const changePullRequest = (
      ref: PullRequestRef,
      change: (pullRequest: PullRequest, now: number) => PullRequest,
    ) =>
      Effect.gen(function* () {
        yield* requireDemoPullRequest(ref);
        state.pullRequest = change(state.pullRequest, yield* Clock.currentTimeMillis);
        yield* changed;

        return state.pullRequest;
      });

    const setSkills = (botId: BotId, skills: DemoState["skills"][string]) => {
      state.skills[botId] = skills;

      return changed;
    };

    const handlers = ClotsRpcs.of({
      WatchBots: () => watch(() => state.bots.map(summaryOfBot)),

      CreateBot: ({ projectId, skills = [], ...fields }) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const bot = yield* addBot(newBot({ ...fields, projectId: projectId ?? null }, now));
          yield* setSkills(bot.id, skills);

          return bot;
        }),

      UpdateBot: ({ botId, name, instructions, color, shape }) =>
        Effect.gen(function* () {
          // A clone keeps the settings of its bot, but it can have a name of its own.
          const settings = {
            ...(instructions === undefined ? {} : { instructions }),
            ...(color === undefined ? {} : { color }),
            ...(shape === undefined ? {} : { shape }),
          };
          const renamesOnly = Object.keys(settings).length === 0;
          yield* renamesOnly ? findBot(botId) : findOriginal(botId);
          const clones = familyOf(botId).filter((bot) => bot.id !== botId);

          yield* updateBots([botId], () => ({
            ...settings,
            ...(name === undefined ? {} : { name }),
          }));
          yield* updateBots(
            clones.map((clone) => clone.id),
            () => settings,
          );
        }),

      SetBotUnread: ({ botId, unread }) =>
        findBot(botId).pipe(Effect.andThen(updateBots([botId], () => ({ unread }))), Effect.asVoid),

      SetBotPinned: ({ botId, pinned }) =>
        findBot(botId).pipe(
          Effect.flatMap((bot) => {
            // A bot that gets pinned goes after the other pinned bots.
            state.bots = [
              ...state.bots.filter((each) => each.id !== botId || !pinned),
              ...(pinned ? [bot] : []),
            ];

            return updateBots([botId], () => ({ pinned }));
          }),
          Effect.asVoid,
        ),

      SetBotMuted: ({ botId, muted }) =>
        findOriginal(botId).pipe(
          Effect.flatMap(() =>
            updateBots(
              familyOf(botId).map((bot) => bot.id),
              () => ({ muted }),
            ),
          ),
          Effect.asVoid,
        ),

      SetBotModel: ({ botId, model }) =>
        findOriginal(botId).pipe(
          Effect.flatMap(() =>
            updateBots(
              familyOf(botId).map((bot) => bot.id),
              () => ({ model }),
            ),
          ),
          Effect.asVoid,
        ),

      SetBotProject: ({ botId, projectId }) =>
        findOriginal(botId).pipe(
          Effect.flatMap(() =>
            updateBots(
              familyOf(botId).map((bot) => bot.id),
              () => ({ projectId }),
            ),
          ),
          Effect.asVoid,
        ),

      DuplicateBot: ({ botId }) =>
        Effect.gen(function* () {
          const source = yield* findBot(botId);
          const now = yield* Clock.currentTimeMillis;
          const { name, instructions, color, shape, model, projectId } = source;
          const copy = yield* addBot(
            newBot({ name: `${name} copy`, instructions, color, shape, model, projectId }, now),
          );
          yield* setSkills(copy.id, state.skills[source.clonedFrom ?? botId] ?? []);

          return copy;
        }),

      DeleteBot: ({ botId }) =>
        Effect.gen(function* () {
          yield* findBot(botId);
          const gone = familyOf(botId).map((bot) => bot.id);

          for (const id of gone) {
            yield* stopTurn(id);
            delete state.messages[id];
            delete state.skills[id];
          }

          state.bots = state.bots.filter((bot) => !gone.includes(bot.id));
          state.schedules = state.schedules.filter((each) => !gone.includes(each.botId));
          yield* changed;
        }),

      ReorderBots: ({ botIds }) =>
        Effect.suspend(() => {
          const moved = botIds.flatMap((id) => state.bots.filter((bot) => bot.id === id));

          // The given bots share out their old places. The other bots keep theirs.
          state.bots = state.bots.map((bot) =>
            botIds.includes(bot.id) ? (moved.shift() ?? bot) : bot,
          );

          return Effect.asVoid(changed);
        }),

      WatchProjects: () =>
        watch(() => ({ projects: state.projects, personalIndex: state.personalIndex })),

      CreateProject: ({ name, directory }) =>
        Effect.gen(function* () {
          yield* requireRoom(state.projects.length);
          const project = { id: crypto.randomUUID(), name: name.trim(), directory };
          state.projects = [...state.projects, project];
          yield* changed;

          return project;
        }),

      RenameProject: ({ projectId, name }) =>
        Effect.suspend(() => {
          state.projects = state.projects.map((project) =>
            project.id === projectId ? { ...project, name: name.trim() } : project,
          );

          return Effect.asVoid(changed);
        }),

      SetProjectDirectory: ({ projectId, directory }) =>
        Effect.suspend(() => {
          state.projects = state.projects.map((project) =>
            project.id === projectId ? { ...project, directory } : project,
          );

          return Effect.asVoid(changed);
        }),

      ReorderProjects: ({ projectIds, personalIndex }) =>
        Effect.suspend(() => {
          state.projects = projectIds.flatMap((id) =>
            state.projects.filter((project) => project.id === id),
          );
          state.personalIndex = personalIndex;

          return Effect.asVoid(changed);
        }),

      DeleteProject: ({ projectId }) =>
        Effect.suspend(() => {
          state.projects = state.projects.filter((project) => project.id !== projectId);
          state.personalIndex = Math.min(state.personalIndex, state.projects.length);

          return Effect.asVoid(
            updateBots(
              state.bots.filter((bot) => bot.projectId === projectId).map((bot) => bot.id),
              () => ({ projectId: null }),
            ),
          );
        }),

      SubscribeThread: ({ botId, afterSequence }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* findBot(botId);
            const subscription = yield* PubSub.subscribe(threadEvents);
            const thread = state.messages[botId] ?? [];
            const stored =
              afterSequence === 0
                ? thread.slice(-PAGE_SIZE)
                : thread.filter((message) => message.sequence > afterSequence);

            return Stream.concat(
              Stream.fromIterable<ThreadEvent>([
                ...stored.map((message) => ({ _tag: "Message" as const, message })),
                { _tag: "Live", state: liveOf(botId) },
              ]),
              Stream.fromSubscription(subscription).pipe(
                Stream.filter((each) => each.botId === botId),
                Stream.map((each) => each.event),
              ),
            );
          }),
        ),

      GetMessages: ({ botId, beforeSequence, afterSequence, limit }) =>
        findBot(botId).pipe(
          Effect.map(() => {
            const thread = state.messages[botId] ?? [];

            return beforeSequence === undefined
              ? thread.filter((each) => each.sequence > (afterSequence ?? 0)).slice(0, limit)
              : thread.filter((each) => each.sequence < beforeSequence).slice(-limit);
          }),
        ),

      ViewBot: ({ botId }) => {
        const count = (change: number) =>
          Effect.sync(() => {
            viewers.set(botId, (viewers.get(botId) ?? 0) + change);
          });

        return Stream.unwrap(
          findBot(botId).pipe(
            Effect.andThen(Effect.acquireRelease(count(1), () => count(-1))),
            Effect.as(Stream.never),
          ),
        );
      },

      SendMessage: ({ botId, messageId, text, attachments, replyToId }) =>
        Effect.gen(function* () {
          yield* findBot(botId);
          const thread = state.messages[botId] ?? [];

          // The app sends a message again when it lost the answer, but the bot gets it only once.
          if (thread.some((each) => each.id === messageId)) {
            return;
          }

          const original = thread.find((each) => each.id === replyToId);
          const message = yield* addMessage(botId, "user", text.slice(0, MAX_TEXT), {
            id: messageId,
            attachments: attachments.map(saveFile),
            ...(original === undefined ? {} : { replyTo: replyTargetOf(original) }),
          });

          yield* answer(botId, message);
        }),

      InterruptBot: ({ botId }) => findBot(botId).pipe(Effect.andThen(stopTurn(botId))),

      ForceStopBot: ({ botId }) => findBot(botId).pipe(Effect.andThen(stopTurn(botId))),

      ResolveApproval: ({ botId, approvalId, decision }) =>
        Effect.gen(function* () {
          yield* findBot(botId);

          if (state.approvals[botId]?.id !== approvalId) {
            return;
          }

          yield* setApproval(botId, undefined);
          const allowed = decision !== "deny";
          yield* enqueue(botId, () => ({
            steps: allowed ? [{ title: "Publishing v2.4.0", kind: "command" }] : [],
            reply: allowed
              ? "Version 2.4.0 is out. In this demo, no command ran. On your own computer, a bot runs it only after you allow it."
              : 'All right, I did not publish it. Say "publish" when you want to try it again.',
          }));
        }),

      // The scripted bots start no tasks, open no browser and ask for no login, so there is nothing to change.
      StopTask: ({ botId }) => Effect.asVoid(findBot(botId)),
      ResolveHandoff: ({ botId }) => Effect.asVoid(findBot(botId)),
      ResolveLoginRequest: ({ botId }) => Effect.asVoid(findBot(botId)),
      ResolveCredentialRequest: ({ botId }) => Effect.asVoid(findBot(botId)),
      StopBrowser: ({ botId }) => Effect.asVoid(findBot(botId)),
      NavigateBrowser: ({ botId }) => Effect.asVoid(findBot(botId)),
      FindLogins: ({ botId }) => Effect.as(findBot(botId), []),
      CopyLogin: () => Effect.fail(new LoginCopyFailed({ message: "The demo has no logins." })),

      WatchSkills: ({ botId }) =>
        watch(() =>
          (state.skills[botId] ?? []).map(({ name, description }) => ({ name, description })),
        ),

      WatchBotSkills: ({ botId }) =>
        Stream.unwrap(findBot(botId).pipe(Effect.as(watch(() => state.skills[botId] ?? [])))),

      SaveBotSkill: ({ botId, skill, previousName }) =>
        Effect.gen(function* () {
          yield* findOriginal(botId);
          const skills = state.skills[botId] ?? [];
          const names = skills.map((each) => each.name);
          const { name } = skill;

          if (!SKILL_NAME.test(name)) {
            return yield* new InvalidSkill({ name, reason: "name" });
          }

          if (name !== previousName && names.includes(name)) {
            return yield* new InvalidSkill({ name, reason: "taken" });
          }

          if (previousName !== undefined && !names.includes(previousName)) {
            return yield* new InvalidSkill({ name: previousName, reason: "missing" });
          }

          yield* requireRoom(skills.length);
          yield* setSkills(
            botId,
            previousName === undefined
              ? [...skills, skill]
              : skills.map((each) => (each.name === previousName ? skill : each)),
          );
        }),

      DeleteBotSkill: ({ botId, name }) =>
        findOriginal(botId).pipe(
          Effect.andThen(
            Effect.suspend(() =>
              setSkills(
                botId,
                (state.skills[botId] ?? []).filter((each) => each.name !== name),
              ),
            ),
          ),
          Effect.asVoid,
        ),

      // A clone lists the routine that it runs.
      WatchSchedules: ({ botId }) =>
        watch(() =>
          state.schedules.filter((each) => each.botId === botId || each.runnerId === botId),
        ),

      CreateSchedule: ({ botId, cron, prompt, place }) =>
        Effect.gen(function* () {
          yield* findOriginal(botId);
          yield* requireRoom(state.schedules.length);
          const schedule = {
            id: crypto.randomUUID() as string,
            botId,
            place: place as RoutinePlace,
            runnerId: null,
            cron,
            prompt,
            paused: false,
            nextRunAt: yield* scheduleAt(cron),
          };
          state.schedules = [...state.schedules, schedule];
          yield* changed;

          return schedule;
        }),

      UpdateSchedule: ({ id, cron, prompt, place }) =>
        Effect.gen(function* () {
          const next = yield* scheduleAt(cron);
          yield* updateSchedule(id, { cron, prompt, place, nextRunAt: next });
        }),

      SetSchedulePaused: ({ id, paused }) =>
        Effect.gen(function* () {
          const schedule = state.schedules.find((each) => each.id === id);
          const now = yield* Clock.currentTimeMillis;

          // The runs that a pause skipped do not run after it.
          yield* updateSchedule(id, {
            paused,
            ...(schedule === undefined
              ? {}
              : { nextRunAt: nextRunAt(schedule.cron, now, timeZone) ?? now }),
          });
        }),

      DeleteSchedule: ({ id }) =>
        Effect.suspend(() => {
          state.schedules = state.schedules.filter((each) => each.id !== id);

          return Effect.asVoid(changed);
        }),

      GetUpdateInfo: () => Effect.succeed({ current: VERSION, serverUpdate: false }),
      UpdateServer: () =>
        Effect.fail(new UpdateFailed({ message: "The demo server has no updates." })),

      GetAccount: () =>
        Effect.map(Clock.currentTimeMillis, (now) => {
          const usage = (
            kind: "session" | "weekly" | "model",
            model: string | null,
            percent: number,
            hours: number,
          ) => ({ kind, model, percent, resetsAt: now + hours * 3_600_000, critical: false });

          return {
            name: "Demo visitor",
            email: "demo@clots.app",
            plan: "Demo",
            usage: [
              usage("session", null, 24, 3),
              usage("weekly", null, 41, 80),
              usage("model", "Opus", 18, 80),
            ],
            checkedAt: now,
          };
        }),

      ReportDiagnostics: () => Effect.void,
      WatchRemoteAccess: () =>
        Stream.concat(Stream.make({ state: "unavailable" as const }), Stream.never),
      SetRemoteAccess: () => Effect.succeed({ state: "unavailable" as const }),

      SearchMessages: ({ query, limit }) => Effect.sync(() => search(query, limit)),

      // The demo sends no push notifications, so it does not keep the token of a phone.
      RegisterPushDevice: () => Effect.void,
      UnregisterPushDevice: () => Effect.void,

      // Without `binaryUploads`, a client sends its files over the socket, so the demo needs no upload route.
      WatchServer: () =>
        Stream.concat(
          Stream.make({
            name: "demo",
            links: [],
            setsProjectDirectory: true,
            pullRequestSummaries: true,
            replies: true,
          }),
          Stream.never,
        ),

      // The demo reaches no other server, and no other server reaches its bots.
      LinkServer: () => Effect.fail(new LinkFailed({ reason: "not_exposed" })),
      UnlinkServer: () => Effect.succeed({ bothSides: true }),
      DeliverBotMessage: ({ botId }) => Effect.fail(new BotNotFound({ botId })),

      GetPullRequest: ({ ref }) => changePullRequest(ref, (pullRequest) => pullRequest),
      GetPullRequestSummary: ({ ref }) =>
        requireDemoPullRequest(ref).pipe(Effect.map(() => summaryOf(state.pullRequest))),
      ReplyToPullRequestThread: ({ ref, threadId, body }) =>
        changePullRequest(ref, (pull, now) => withThreadReply(pull, threadId, body, now)),
      ResolvePullRequestThread: ({ ref, threadId }) =>
        changePullRequest(ref, (pull) => withResolvedThread(pull, threadId)),
      CommentOnPullRequest: ({ ref, body }) =>
        changePullRequest(ref, (pull, now) => withComment(pull, body, now)),
      ReviewPullRequest: ({ ref, event, body }) =>
        changePullRequest(ref, (pull, now) => withReview(pull, event, body, [], now)),
      SubmitPullRequestReview: ({ ref, event, body, comments }) =>
        changePullRequest(ref, (pull, now) => withReview(pull, event, body, comments, now)),
      ListPullRequestReviewerCandidates: ({ ref }) =>
        requireDemoPullRequest(ref).pipe(Effect.as(REVIEWER_CANDIDATES)),
      RequestPullRequestReviewer: ({ ref, login }) =>
        changePullRequest(ref, (pull) => withReviewer(pull, login)),
      SetPullRequestFileViewed: ({ ref, path, viewed }) =>
        changePullRequest(ref, (pull) => withViewedFile(pull, path, viewed)),
      MarkPullRequestFileViewed: ({ ref, path, viewed }) =>
        changePullRequest(ref, (pull) => withViewedFile(pull, path, viewed)).pipe(
          Effect.as({ path, viewed }),
        ),
    });

    return { handlers, runDueRoutines, findFile: (id: string) => files.get(id) };
  });
