import {
  BotNotFound,
  CloneIsReadOnly,
  ClotsRpcs,
  InvalidSkill,
  ProjectDirectoryNotFound,
  GitHubError,
  UpdateFailed,
  botsToNotify,
  countsInBadge,
  normalizeServerUrl,
  type ServerInfo,
  type BotId,
  type BotSummary,
} from "@clots/contracts";
import { Effect, PubSub, Stream } from "effect";
import { cpSync, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { readAccount } from "../account/Account.ts";
import * as PullRequests from "../github/PullRequests.ts";
import { deleteBotSkill, readBotSkills, saveBotSkill, writeBotSkills } from "../bots/BotPlugin.ts";
import { BotRepository, type StoredBot } from "../bots/BotRepository.ts";
import { Peers } from "../bots/Peers.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { ClotsConfig } from "../config.ts";
import { closeBrowser, navigateBrowser } from "../browser/BrowserEnvironment.ts";
import { ProjectRepository } from "../projects/ProjectRepository.ts";
import { PushDevices } from "../push/PushDevices.ts";
import { sendBotNotification } from "../push/PushNotifications.ts";
import { ScheduleRepository } from "../schedules/ScheduleRepository.ts";
import { appendDiagnostics } from "../service/DiagnosticsLog.ts";
import { availableServerUpdate, installRelease, updateInfo } from "../service/Update.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";

/** Runs a call to GitHub. A failure that gh did not explain still reaches the client as a `GitHubError`. */
const github = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({
    try: call,
    catch: (error) =>
      error instanceof GitHubError
        ? error
        : new GitHubError({ message: error instanceof Error ? error.message : String(error) }),
  });

/**
 * Resolves the directory that the operator typed for a project to an absolute path. An empty field
 * gives null, a project without a directory. A path that is not a directory on the host fails.
 */
const projectDirectory = (
  directory: string | null,
): Effect.Effect<string | null, ProjectDirectoryNotFound> => {
  if (directory === null || directory.trim() === "") {
    return Effect.succeed(null);
  }

  // The operator types the path, often with `~` for the home directory.
  const absolute = resolve(directory.trim().replace(/^~(?=$|\/)/, homedir()));

  if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
    return Effect.fail(new ProjectDirectoryNotFound({ directory: absolute }));
  }

  return Effect.succeed(absolute);
};

/** The longest status line. The sidebar and the bot picker truncate it to their width, so this only caps what goes over the wire. */
const STATUS_LINE_LENGTH = 300;

/** Cuts a status line to its length. A cut line ends in an ellipsis, so it never stops mid-word without a sign. */
const shorten = (line: string) =>
  line.length <= STATUS_LINE_LENGTH ? line : `${line.slice(0, STATUS_LINE_LENGTH - 1).trimEnd()}…`;

/** Matches the path in the text of a lines chip, such as `#12 src/app/a.ts:30`, up to its file name. */
const CHIP_PATH = /^(#\d+ )\S*\/(\S+:\d)/;

/**
 * Turns a message into the plain text of a status line. A link shows its text, and a lines chip only
 * its file name, as the chip in the thread does. The marks of headings, emphasis, code and quotes go away.
 */
export const plainStatusLine = (text: string) =>
  shorten(
    text
      .replaceAll(/\[([^\]]*)\]\([^)\s]*\)/g, (_link, label: string) =>
        label.replace(CHIP_PATH, "$1$2"),
      )
      .replaceAll(/^#+\s+|[*_`>]+/gm, "")
      .replaceAll(/\s+/g, " ")
      .trim(),
  );

export const HandlersLayer = ClotsRpcs.toLayer(
  Effect.gen(function* () {
    const bots = yield* BotRepository;
    const sessions = yield* BotSessions;
    const schedules = yield* ScheduleRepository;
    const projects = yield* ProjectRepository;
    const pushDevices = yield* PushDevices;
    const config = yield* ClotsConfig;
    const sidecar = yield* Sidecar;
    const peers = yield* Peers;

    const requireBot = (botId: BotId) =>
      bots
        .find(botId)
        .pipe(
          Effect.flatMap((bot) =>
            bot === undefined ? Effect.fail(new BotNotFound({ botId })) : Effect.succeed(bot),
          ),
        );

    /** Refuses a change of a clone's settings, skills or project, which follow the bot that it was cloned from. */
    const requireNoClone = (bot: StoredBot) =>
      bot.clonedFrom === null ? Effect.void : Effect.fail(new CloneIsReadOnly({ botId: bot.id }));

    const summarize = (bot: StoredBot): BotSummary => {
      const live = sessions.live(bot.id);
      const statusLine = {
        // The list shows plain text, so the markdown marks of a reply go away.
        idle: plainStatusLine(bot.lastMessageText ?? "No messages yet"),
        working: live.steps.at(-1)?.title ?? "Working…",
        waiting: "Needs you",
      }[live.status];

      return {
        id: bot.id,
        name: bot.name,
        instructions: bot.instructions,
        color: bot.color,
        shape: bot.shape,
        model: bot.model,
        projectId: bot.projectId,
        clonedFrom: bot.clonedFrom,
        lastMessageAt: bot.lastMessageAt,
        unread: bot.unread,
        pinned: bot.pinned,
        muted: bot.muted,
        createdAt: bot.createdAt,
        // Work in the background, such as a subagent, keeps the bot working after its turn ends.
        status: live.status === "idle" && live.tasks.length > 0 ? "working" : live.status,
        statusLine,
        turnEndedAt: sessions.turnEndedAt(bot.id),
      };
    };

    /** Delay for coalescing rapid status bursts (such as end-of-turn updates) into one bot-list snapshot. */
    const WATCH_BOTS_COALESCE = "30 millis";

    /** Compares two RPC snapshots by their wire representation, so identical updates stay off the socket. */
    const sameSnapshot = <A>(before: A, after: A) =>
      JSON.stringify(before) === JSON.stringify(after);

    /**
     * Emits the current value, then reads again on each matching change signal. Subscribes before the
     * first read so no change falls in between, and drops snapshots identical to the previous one.
     */
    const watch = <A, E>(
      read: Effect.Effect<A>,
      source: PubSub.PubSub<E>,
      transform: (stream: Stream.Stream<E>) => Stream.Stream<unknown> = (stream) => stream,
    ) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(source);
          const initial = yield* read;

          return Stream.concat(
            Stream.make(initial),
            transform(Stream.fromSubscription(subscription)).pipe(Stream.mapEffect(() => read)),
          ).pipe(Stream.changesWith(sameSnapshot));
        }),
      );

    const summaries = bots.list.pipe(Effect.map((list) => list.map(summarize)));

    /** Sends one notification to every phone, and forgets the phones that cannot get it anymore. */
    const notifyPhones = (bot: BotSummary, unreadCount: number) =>
      Effect.gen(function* () {
        const tokens = yield* pushDevices.list;
        if (tokens.length === 0) {
          return;
        }

        const gone = yield* Effect.promise(() => sendBotNotification(tokens, bot, unreadCount));
        yield* Effect.forEach(gone, pushDevices.remove);
      }).pipe(
        // A failed notification must not stop the next ones.
        Effect.catchCause((cause) => Effect.logWarning("A push notification failed", cause)),
      );

    // A phone in a pocket has no connection, so the server tells it that a bot finished or waits.
    let before = yield* summaries;
    yield* Stream.fromPubSub(sessions.statusChanges).pipe(
      Stream.mapEffect(() => summaries),
      Stream.runForEach((list) => {
        // The operator reads the conversation that they look at on any device, so it needs no push.
        const changed = botsToNotify(before, list).filter((bot) => !sessions.hasFocus(bot.id));
        before = list;
        const unreadCount = list.filter(countsInBadge).length;

        return Effect.forEach(changed, (bot) => notifyPhones(bot, unreadCount));
      }),
      Effect.forkScoped,
    );

    return {
      WatchBots: () =>
        watch(summaries, sessions.statusChanges, (stream) =>
          stream.pipe(Stream.debounce(WATCH_BOTS_COALESCE)),
        ),

      CreateBot: ({ projectId, skills = [], ...newBot }) =>
        bots.create({ ...newBot, projectId: projectId ?? null }).pipe(
          Effect.tap((bot) => Effect.sync(() => writeBotSkills(bot, skills))),
          Effect.tap(() => PubSub.publish(sessions.statusChanges, undefined)),
        ),

      WatchProjects: () => watch(projects.list, projects.changes),

      CreateProject: ({ name, directory }) =>
        // Same-name projects merge across linked servers, so a space around a name must not split them.
        projectDirectory(directory).pipe(
          Effect.flatMap((absolute) => projects.create(name.trim(), absolute)),
        ),

      RenameProject: ({ projectId, name }) => projects.rename(projectId, name.trim()),

      SetProjectDirectory: ({ projectId, directory }) =>
        Effect.gen(function* () {
          const absolute = yield* projectDirectory(directory);
          const moved = (yield* bots.list).filter((bot) => bot.projectId === projectId);
          yield* projects.setDirectory(projectId, absolute);

          // A running session belongs to the old directory.
          yield* Effect.forEach(moved, (bot) => sessions.stop(bot.id));
          yield* PubSub.publish(sessions.statusChanges, undefined);
        }),

      ReorderProjects: ({ projectIds, personalIndex }) =>
        projects.reorder(projectIds, personalIndex),

      DeleteProject: ({ projectId }) =>
        Effect.gen(function* () {
          const moved = (yield* bots.list).filter((bot) => bot.projectId === projectId);
          yield* projects.remove(projectId);

          // A running session belongs to the old directory.
          yield* Effect.forEach(moved, (bot) => sessions.stop(bot.id));
          yield* PubSub.publish(sessions.statusChanges, undefined);
        }),

      SetBotProject: ({ botId, projectId }) =>
        Effect.gen(function* () {
          // A clone stays in the project of its bot, and a move of that bot takes the clone along.
          yield* requireBot(botId).pipe(Effect.tap(requireNoClone));
          const clones = (yield* bots.list).filter((bot) => bot.clonedFrom === botId);
          yield* bots.setProject(botId, projectId);

          // The running sessions belong to the old directory.
          yield* Effect.forEach([botId, ...clones.map((clone) => clone.id)], (id) =>
            sessions.stop(id),
          );
          yield* PubSub.publish(sessions.statusChanges, undefined);
        }),

      UpdateBot: ({ botId, ...changes }) =>
        requireBot(botId).pipe(
          // A clone keeps the settings of its bot, but the operator can rename it.
          Effect.tap((bot) =>
            changes.instructions === undefined &&
            changes.color === undefined &&
            changes.shape === undefined
              ? Effect.void
              : requireNoClone(bot),
          ),
          Effect.tap(() => bots.update(botId, changes)),
          Effect.flatMap((bot) => sessions.noteSettingsChange(bot, changes)),
          Effect.andThen(PubSub.publish(sessions.statusChanges, undefined)),
          Effect.asVoid,
        ),

      StopBrowser: ({ botId }) => requireBot(botId).pipe(Effect.flatMap(closeBrowser)),

      NavigateBrowser: ({ botId, action, target }) =>
        requireBot(botId).pipe(Effect.flatMap((bot) => navigateBrowser(bot, action, target))),

      ReorderBots: ({ botIds }) =>
        bots
          .reorder(botIds)
          .pipe(Effect.andThen(PubSub.publish(sessions.statusChanges, undefined)), Effect.asVoid),

      SetBotUnread: ({ botId, unread }) =>
        requireBot(botId).pipe(
          Effect.flatMap((bot) =>
            bot.unread === unread
              ? Effect.void
              : bots
                  .setUnread(botId, unread)
                  .pipe(Effect.andThen(PubSub.publish(sessions.statusChanges, undefined))),
          ),
          Effect.asVoid,
        ),

      SetBotPinned: ({ botId, pinned }) =>
        requireBot(botId).pipe(
          Effect.flatMap((bot) =>
            bot.pinned === pinned
              ? Effect.void
              : bots
                  .setPinned(botId, pinned)
                  .pipe(Effect.andThen(PubSub.publish(sessions.statusChanges, undefined))),
          ),
          Effect.asVoid,
        ),

      SetBotMuted: ({ botId, muted }) =>
        requireBot(botId).pipe(
          Effect.tap(requireNoClone),
          Effect.andThen(bots.setMuted(botId, muted)),
          Effect.andThen(PubSub.publish(sessions.statusChanges, undefined)),
          Effect.asVoid,
        ),

      DuplicateBot: ({ botId }) =>
        Effect.gen(function* () {
          const source = yield* requireBot(botId);
          const { name, instructions, color, shape, model, projectId } = source;
          const copy = yield* bots.create({
            name: `${name} copy`,
            instructions,
            color,
            shape,
            model,
            projectId,
          });

          // The copy starts with the memory and the skills of the bot, and after that it keeps its own.
          const sourceDirectory = source.parentDirectory ?? source.workingDirectory;
          for (const folder of ["memory", "plugin"]) {
            if (existsSync(join(sourceDirectory, folder))) {
              cpSync(join(sourceDirectory, folder), join(copy.workingDirectory, folder), {
                recursive: true,
              });
            }
          }

          yield* PubSub.publish(sessions.statusChanges, undefined);

          return copy;
        }),

      DeleteBot: ({ botId }) =>
        requireBot(botId).pipe(Effect.flatMap((bot) => sessions.deleteBot(bot))),

      SetBotModel: ({ botId, model }) =>
        Effect.gen(function* () {
          yield* requireBot(botId).pipe(Effect.tap(requireNoClone));
          yield* bots.setModel(botId, model);

          // The clones mirror the bot's model, so their running sessions switch with it.
          const clones = (yield* bots.list).filter((bot) => bot.clonedFrom === botId);
          yield* Effect.forEach([botId, ...clones.map((clone) => clone.id)], (id) =>
            sessions.setModel(id, model),
          );
          yield* PubSub.publish(sessions.statusChanges, undefined);
        }),

      SubscribeThread: ({ botId, afterSequence }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* requireBot(botId);

            // Subscribe before the replay, so that no event falls between the replay and the live part.
            const subscription = yield* PubSub.subscribe(sessions.events(botId));
            // A client without messages shows one page. It asks for older pages as the operator scrolls up.
            const stored =
              afterSequence === 0
                ? yield* bots.messagesBefore(botId, Number.MAX_SAFE_INTEGER)
                : yield* bots.messagesAfter(botId, afterSequence);
            const replayedThrough = stored.at(-1)?.sequence ?? afterSequence;

            return Stream.fromIterable(
              stored.map((message) => ({ _tag: "Message" as const, message })),
            ).pipe(
              Stream.concat(Stream.make({ _tag: "Live" as const, state: sessions.live(botId) })),
              Stream.concat(
                Stream.fromSubscription(subscription).pipe(
                  Stream.filter(
                    (event) => event._tag !== "Message" || event.message.sequence > replayedThrough,
                  ),
                ),
              ),
            );
          }),
        ),

      GetMessages: ({ botId, beforeSequence, afterSequence, limit }) =>
        requireBot(botId).pipe(
          Effect.andThen(
            beforeSequence === undefined
              ? bots.messagesAfter(botId, afterSequence ?? 0, limit)
              : bots.messagesBefore(botId, beforeSequence, limit),
          ),
        ),

      // The stream sends nothing. It lives as long as the conversation is on screen, so the operator views the bot until it ends.
      ViewBot: ({ botId, focused = false }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* requireBot(botId);
            yield* sessions.view(botId, focused);

            return Stream.never;
          }),
        ),

      SendMessage: ({ botId, messageId, text, attachments, attachmentIds }) =>
        requireBot(botId).pipe(
          Effect.flatMap((bot) =>
            sessions.send(bot, "user", text, attachments, messageId, attachmentIds),
          ),
        ),

      DeliverBotMessage: ({ botId, from, text }) =>
        requireBot(botId).pipe(
          // A linked server reaches only the bots of the project with the same name, Personal with Personal.
          Effect.filterOrFail(
            (bot) => bot.projectName === from.project,
            () => new BotNotFound({ botId }),
          ),
          Effect.flatMap((bot) =>
            sessions.send(bot, "bot", `@${from.name} (on ${from.server}): ${text}`),
          ),
        ),

      InterruptBot: ({ botId }) =>
        requireBot(botId).pipe(Effect.andThen(sessions.interrupt(botId))),

      ForceStopBot: ({ botId }) =>
        requireBot(botId).pipe(Effect.andThen(sessions.forceStop(botId))),

      StopTask: ({ botId, taskId }) =>
        requireBot(botId).pipe(Effect.andThen(sessions.stopTask(botId, taskId))),

      ResolveApproval: ({ botId, approvalId, decision }) =>
        requireBot(botId).pipe(
          Effect.andThen(sessions.resolveApproval(botId, approvalId, decision)),
        ),

      ResolveHandoff: ({ botId, handoffId }) =>
        requireBot(botId).pipe(Effect.andThen(sessions.resolveHandoff(botId, handoffId))),

      ResolveLoginRequest: ({ botId, requestId, decision }) =>
        requireBot(botId).pipe(
          Effect.andThen(sessions.resolveLoginRequest(botId, requestId, decision)),
        ),

      FindLogins: ({ botId, url }) =>
        requireBot(botId).pipe(Effect.flatMap((bot) => sessions.findLogins(bot, url))),

      CopyLogin: ({ botId, fromBotId, url }) =>
        Effect.all([requireBot(botId), requireBot(fromBotId)]).pipe(
          Effect.flatMap(([bot, source]) => sessions.copyLogin(bot, source, url)),
        ),

      WatchSkills: ({ botId }) =>
        watch(bots.skills(botId), sessions.skillChanges, (stream) =>
          stream.pipe(Stream.filter((changed) => changed === botId)),
        ).pipe(
          // A bot that never ran has no list yet. A short session lists its skills in the background.
          Stream.tap((list) =>
            list.length > 0
              ? Effect.void
              : bots.find(botId).pipe(
                  Effect.flatMap((bot) =>
                    bot === undefined ? Effect.void : sessions.loadSkills(bot),
                  ),
                  Effect.forkDetach,
                  Effect.asVoid,
                ),
          ),
        ),

      WatchBotSkills: ({ botId }) =>
        Stream.unwrap(
          requireBot(botId).pipe(
            Effect.map((bot) =>
              watch(
                Effect.sync(() => readBotSkills(bot)),
                sessions.ownSkillChanges,
                (stream) => stream.pipe(Stream.filter((changed) => changed === botId)),
              ),
            ),
          ),
        ),

      SaveBotSkill: ({ botId, skill, previousName }) =>
        Effect.gen(function* () {
          const bot = yield* requireBot(botId).pipe(Effect.tap(requireNoClone));
          const reason = saveBotSkill(bot, skill, previousName);

          if (reason !== undefined) {
            return yield* new InvalidSkill({ name: skill.name, reason });
          }

          yield* sessions.checkOwnSkills(bot);
        }),

      DeleteBotSkill: ({ botId, name }) =>
        Effect.gen(function* () {
          const bot = yield* requireBot(botId).pipe(Effect.tap(requireNoClone));
          const reason = deleteBotSkill(bot, name);

          if (reason !== undefined) {
            return yield* new InvalidSkill({ name, reason });
          }

          yield* sessions.checkOwnSkills(bot);
        }),

      WatchSchedules: ({ botId }) =>
        watch(schedules.list(botId), schedules.changes, (stream) =>
          stream.pipe(Stream.filter((changed) => changed === botId)),
        ),

      CreateSchedule: ({ botId, cron, prompt, place }) =>
        requireBot(botId).pipe(
          Effect.flatMap((bot) => sessions.createRoutine(bot, { cron, prompt, place })),
        ),

      UpdateSchedule: ({ id, cron, prompt, place }) =>
        Effect.gen(function* () {
          const routine = yield* schedules.find(id);
          const owner = routine === undefined ? undefined : yield* bots.find(routine.botId);
          if (routine === undefined || owner === undefined) {
            return;
          }

          yield* sessions.updateRoutine(owner, routine, { cron, prompt, place });
        }),

      SetSchedulePaused: ({ id, paused }) => schedules.setPaused(id, paused),

      DeleteSchedule: ({ id }) =>
        schedules
          .find(id)
          .pipe(
            Effect.flatMap((routine) =>
              routine === undefined ? Effect.void : sessions.deleteRoutine(routine),
            ),
          ),

      GetUpdateInfo: () => Effect.promise(() => updateInfo()),

      GetAccount: () => Effect.promise(() => readAccount(config.claudePath, config.home)),

      GetPullRequest: ({ ref }) => github(() => PullRequests.getPullRequest(ref)),
      GetPullRequestSummary: ({ ref }) => github(() => PullRequests.getPullRequestSummary(ref)),
      ReplyToPullRequestThread: ({ ref, threadId, body }) =>
        github(() => PullRequests.replyToThread(ref, threadId, body)),
      ResolvePullRequestThread: ({ ref, threadId }) =>
        github(() => PullRequests.resolveThread(ref, threadId)),
      CommentOnPullRequest: ({ ref, body }) =>
        github(() => PullRequests.commentOnPullRequest(ref, body)),
      ReviewPullRequest: ({ ref, event, body }) =>
        github(() => PullRequests.reviewPullRequest(ref, event, body)),
      SubmitPullRequestReview: ({ ref, event, body, comments }) =>
        github(() => PullRequests.submitReview(ref, event, body, comments)),
      ListPullRequestReviewerCandidates: ({ ref }) =>
        github(() => PullRequests.listReviewerCandidates(ref)),
      RequestPullRequestReviewer: ({ ref, login }) =>
        github(() => PullRequests.requestReviewer(ref, login)),
      SetPullRequestFileViewed: ({ ref, path, viewed }) =>
        github(() => PullRequests.setFileViewed(ref, path, viewed)),
      MarkPullRequestFileViewed: ({ ref, path, viewed }) =>
        github(() => PullRequests.markFileViewed(ref, path, viewed)),

      ReportDiagnostics: ({ report }) =>
        Effect.sync(() =>
          appendDiagnostics(config.home, { at: new Date().toISOString(), ...report }),
        ),

      RegisterPushDevice: ({ token }) => pushDevices.register(token),

      UnregisterPushDevice: ({ token }) => pushDevices.remove(token),

      // The sidecar caches its status in memory and updates as `status.json` changes.
      WatchRemoteAccess: () =>
        Stream.tick("1 second").pipe(
          Stream.mapEffect(() => sidecar.status),
          Stream.changesWith(sameSnapshot),
        ),

      SetRemoteAccess: ({ enabled }) => sidecar.setEnabled(enabled),

      // The links' names and states change without an event, so the server looks again each second.
      WatchServer: () =>
        Stream.tick("1 second").pipe(
          Stream.mapEffect(() =>
            sidecar.status.pipe(
              Effect.map((remote): ServerInfo => ({
                name: peers.ownName,
                ...(remote.url === undefined ? {} : { url: normalizeServerUrl(remote.url) }),
                links: peers.links(),
                setsProjectDirectory: true,
                pullRequestSummaries: true,
                binaryUploads: true,
              })),
            ),
          ),
          Stream.changesWith(sameSnapshot),
        ),

      LinkServer: ({ url, linkBack = true }) => peers.link(url, linkBack),

      UnlinkServer: ({ url, unlinkBack = true }) => peers.unlink(url, unlinkBack),

      SearchMessages: ({ query, limit }) => bots.searchMessages(query, limit),

      UpdateServer: () =>
        Effect.tryPromise({
          try: async () => {
            await installRelease(await availableServerUpdate());

            // The service starts the new binary when this process ends. The pause lets the answer reach the client first.
            setTimeout(() => process.exit(0), 500);
          },
          catch: (error) =>
            new UpdateFailed({ message: error instanceof Error ? error.message : String(error) }),
        }),
    };
  }),
);
