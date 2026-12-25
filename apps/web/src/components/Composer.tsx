import { formatSize, type BinaryUpload } from "@clots/client-runtime";
import { MAX_UPLOAD_BYTES, type BotId, type BotStatus } from "@clots/contracts";
import { ArrowUpIcon, FileTextIcon, MicIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import {
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type Ref,
} from "react";

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { InputGroup, InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { useMessageScroller } from "@/components/ui/message-scroller";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useBotServer } from "@/hooks/use-bot-server";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useVoiceInput } from "@/hooks/use-voice-input";

import { client } from "../client.ts";
import { drafts, saveDraft } from "../drafts.ts";
import { followChatInserts } from "../pull-requests.ts";
import {
  addSentMessage,
  confirmSentMessage,
  dropSentMessage,
  markSentMidTurn,
} from "../sent-messages.ts";
import { BackgroundTasks } from "./BackgroundTasks.tsx";
import { StopLine } from "./StopLine.tsx";
import { Collapse } from "./Collapse.tsx";
import { ComposerField, type ComposerFieldHandle } from "./ComposerField.tsx";

/** A file that waits in the composer. `previewUrl` is set for an image. */
interface DraftFile {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string | undefined;
}

/** The files that wait in the composer of each bot. A file cannot go in storage, so it stays until the page reloads. */
const draftFiles = new Map<BotId, ReadonlyArray<DraftFile>>();

/** The last send to each bot. The next send waits for it, so the server stores fast sends in the order that the operator sent them. */
const lastSends = new Map<BotId, Promise<unknown>>();

/**
 * The id of a failed send whose text and files are back in the composer. A resend keeps the id, so the
 * server ignores it when the first send reached it after all. An edit of the draft drops the id.
 */
const failedSendIds = new Map<BotId, string>();

/** Reads a file as raw bytes so it can upload over HTTP, or fall back to base64 on older servers. */
const toBinaryUpload = async (file: File): Promise<BinaryUpload> => ({
  name: file.name,
  mediaType: file.type || "application/octet-stream",
  bytes: new Uint8Array(await file.arrayBuffer()),
});

/** The look of the send and the stop button, in the blue of the sent bubbles. */
const ROUND_BUTTON =
  "size-7 rounded-full bg-bubble-sent text-bubble-sent-foreground hover:bg-bubble-sent/80";

/** The message field of a thread. It takes text, and files by paste, by drop or from the file dialog. */
export function Composer({
  botId,
  botName,
  status,
  autoFocus = true,
  onSend,
  ref,
}: {
  botId: BotId;
  botName: string;
  status: BotStatus;
  /** Gives the field the focus when the bot opens. A new bot leaves it to its instructions. */
  autoFocus?: boolean;
  /** Tells the thread that the operator sent a message, so it can leave an old part of its history. */
  onSend?: () => void;
  /** Lets the thread put the caret in the field, such as after the operator saves the instructions of a new bot. */
  ref?: Ref<{ focus(): void }>;
}) {
  const [draft, setDraft] = useState(() => drafts.get().get(botId)?.text ?? "");
  const [files, setFiles] = useState(() => draftFiles.get(botId) ?? []);
  const [tooLarge, setTooLarge] = useState(false);
  const fileDialog = useRef<HTMLInputElement>(null);
  const field = useRef<ComposerFieldHandle>(null);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus() }));
  const { scrollToEnd } = useMessageScroller();
  const server = useBotServer(botId);
  const voice = useVoiceInput((text) => field.current?.insertText(text));
  // The server of an offline bot can not take a message, so the composer waits for it.
  const canSend = !server.offline && (draft.trim() !== "" || files.length > 0);

  /** Keeps the draft, so it is still there when the operator comes back to the bot. The draft outlives the composer. */
  const keepDraft = (text: string, kept: ReadonlyArray<DraftFile>) => {
    draftFiles.set(botId, kept);
    saveDraft(botId, { text, fileCount: kept.length });
  };

  // A draft that another window saved comes without its files, so the composer counts them again when it opens.
  useMountEffect(() => keepDraft(draft, files));

  // A comment from the pull request pane lands in the field as chips and text, to go with the next message.
  useMountEffect(() =>
    followChatInserts(botId, (insert) => field.current?.addPullRequestComment(insert)),
  );

  /** Takes the text that the operator types. A send changes the files before it renders, so the kept files are the current ones. */
  const changeText = (text: string) => {
    failedSendIds.delete(botId);
    voice.dismissFailure();
    setDraft(text);
    keepDraft(text, draftFiles.get(botId) ?? []);
  };

  const changeFiles = (next: ReadonlyArray<DraftFile>) => {
    failedSendIds.delete(botId);
    setFiles(next);
    keepDraft(draft, next);
  };

  const addFiles = (added: Iterable<File>) => {
    const accepted = [...added].filter((file) => file.size <= MAX_UPLOAD_BYTES);
    setTooLarge(accepted.length < [...added].length);
    changeFiles([
      ...files,
      ...accepted.map((file) => ({
        id: crypto.randomUUID(),
        file,
        previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      })),
    ]);
  };

  const removeFile = (removed: DraftFile) => {
    if (removed.previewUrl !== undefined) {
      URL.revokeObjectURL(removed.previewUrl);
    }

    changeFiles(files.filter((file) => file.id !== removed.id));
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) {
      return;
    }

    // A sent message wants its answer in view, so the thread follows its end again, as the arrow button does.
    scrollToEnd({ behavior: "smooth" });
    onSend?.();

    const text = draft.trim();
    const sending = files;
    const messageId = failedSendIds.get(botId) ?? crypto.randomUUID();
    failedSendIds.delete(botId);
    field.current?.clear();
    setFiles([]);
    keepDraft("", []);
    setTooLarge(false);

    if (client.thread(botId).get().live.status !== "idle") {
      markSentMidTurn(messageId);
    }

    // The thread shows the message at once. The id lets the server's copy take its place.
    addSentMessage({
      id: messageId,
      botId,
      text,
      createdAt: Date.now(),
      files: sending.map(({ file, previewUrl }) => ({
        name: file.name,
        mediaType: file.type || "application/octet-stream",
        size: file.size,
        previewUrl,
      })),
      stored: false,
    });

    const binaryFiles = Promise.all(sending.map((file) => toBinaryUpload(file.file)));
    const previousSend = lastSends.get(botId) ?? Promise.resolve();
    const request = previousSend.then(async () =>
      client.sendMessageWithFiles(botId, messageId, text, await binaryFiles),
    );
    lastSends.set(
      botId,
      request.catch(() => undefined),
    );

    try {
      await request;
    } catch {
      // A failed send takes the message out of the thread and keeps it with its files, so the operator can send it again.
      dropSentMessage(messageId);
      setFiles(sending);
      keepDraft(text, sending);
      field.current?.setText(text);
      // The text change above drops the id, so the id is kept only after it.
      failedSendIds.set(botId, messageId);

      return;
    }

    // The sent message now owns the image previews. It lets them go when the server's images show.
    confirmSentMessage(botId, messageId);
  };

  let placeholder = `Message ${botName}`;
  if (server.offline) {
    placeholder = `${server.name} is offline`;
  } else if (files.length > 0) {
    placeholder = "Add a message, or hit send";
  }

  const dropFiles = (event: DragEvent) => {
    if (server.offline || event.dataTransfer.files.length === 0) {
      return;
    }

    event.preventDefault();
    addFiles(event.dataTransfer.files);
  };

  return (
    <form
      onSubmit={send}
      onDrop={dropFiles}
      onDragOver={(event) => event.preventDefault()}
      className="mx-auto w-full max-w-[calc(var(--chat-content-max-width)+2rem)] px-4 pb-4"
    >
      <input
        ref={fileDialog}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          addFiles(event.target.files ?? []);
          // The same file can then be picked again.
          event.target.value = "";
        }}
      />

      <StopLine botId={botId} />
      <BackgroundTasks botId={botId} />

      <div className="relative rounded-[1.25rem] border border-input bg-muted/40 transition-colors duration-150 focus-within:border-ring">
        <Collapse open={files.length > 0 || tooLarge || voice.failure !== undefined}>
          <AttachmentGroup className="px-2 pt-2">
            {files.map((file) => (
              <Attachment
                key={file.id}
                size="sm"
                className="transition-[opacity,scale] duration-200 ease-out starting:scale-95 starting:opacity-0 motion-reduce:starting:scale-100"
              >
                {file.previewUrl === undefined ? (
                  <AttachmentMedia>
                    <FileTextIcon />
                  </AttachmentMedia>
                ) : (
                  <AttachmentMedia variant="image">
                    <img src={file.previewUrl} alt="" />
                  </AttachmentMedia>
                )}
                <AttachmentContent>
                  <AttachmentTitle>{file.file.name}</AttachmentTitle>
                  <AttachmentDescription>{formatSize(file.file.size)}</AttachmentDescription>
                </AttachmentContent>
                <AttachmentActions>
                  <AttachmentAction
                    aria-label={`Remove ${file.file.name}`}
                    onClick={() => removeFile(file)}
                  >
                    <XIcon />
                  </AttachmentAction>
                </AttachmentActions>
              </Attachment>
            ))}
          </AttachmentGroup>
          {tooLarge && (
            <p className="px-3.5 pt-2 text-xs text-destructive">
              A file is larger than 10 MB and was left out.
            </p>
          )}
          {voice.failure !== undefined && (
            <p role="alert" className="px-3.5 pt-2 text-xs text-destructive">
              {voice.failure}
            </p>
          )}
        </Collapse>

        {/* The wrapper draws the border, so the group itself has none. An empty draft must not gray it out. */}
        <InputGroup className="h-auto items-end border-0 bg-transparent py-1 pr-1 pl-1 has-disabled:bg-transparent has-disabled:opacity-100 has-[[data-slot=input-group-control]:focus-visible]:ring-0 dark:bg-transparent dark:has-disabled:bg-transparent">
          <InputGroupAddon align="inline-start" className="py-0.5">
            <InputGroupButton
              size="icon-xs"
              aria-label="Attach files"
              className="size-7 rounded-full text-muted-foreground"
              disabled={server.offline}
              onClick={() => fileDialog.current?.click()}
            >
              <PlusIcon />
            </InputGroupButton>
          </InputGroupAddon>
          {/* The editor reads `readOnly` only when it starts, so the field starts again when the server goes or comes back. */}
          <ComposerField
            key={server.offline ? "offline" : "online"}
            ref={field}
            botId={botId}
            placeholder={placeholder}
            readOnly={server.offline}
            initialText={draft}
            onTextChange={changeText}
            onEnter={() => void send()}
            onFiles={addFiles}
            autoFocus={autoFocus}
          />
          <InputGroupAddon align="inline-end" className="gap-1 py-0.5">
            {voice.available && <VoiceButton voice={voice} disabled={server.offline} />}
            {status === "idle" ? (
              <InputGroupButton
                type="submit"
                variant="default"
                size="icon-xs"
                aria-label="Send"
                disabled={!canSend}
                className={ROUND_BUTTON}
              >
                <ArrowUpIcon />
              </InputGroupButton>
            ) : (
              <InputGroupButton
                variant="default"
                size="icon-xs"
                aria-label="Stop"
                disabled={server.offline}
                className={ROUND_BUTTON}
                onClick={() => client.interruptBot(botId)}
              >
                <SquareIcon className="size-3 fill-current" />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </div>
    </form>
  );
}

/** The tooltip and label of the voice button in each state. */
const VOICE_LABEL = {
  idle: "Voice input",
  recording: "Stop and insert the text",
  transcribing: "Turning speech into text…",
} as const;

/** Starts and stops the voice input. It pulses while it records and spins while the Mac transcribes. */
function VoiceButton({
  voice,
  disabled,
}: {
  voice: ReturnType<typeof useVoiceInput>;
  disabled: boolean;
}) {
  const recording = voice.state === "recording";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            size="icon-xs"
            aria-label={VOICE_LABEL[voice.state]}
            aria-pressed={recording}
            disabled={disabled || voice.state === "transcribing"}
            className={cn(
              "size-7 rounded-full text-muted-foreground",
              recording &&
                "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive",
            )}
            onClick={voice.toggle}
          />
        }
      >
        {voice.state === "transcribing" ? (
          <Spinner />
        ) : (
          <MicIcon className={cn(recording && "animate-pulse motion-reduce:animate-none")} />
        )}
      </TooltipTrigger>
      <TooltipContent>
        {VOICE_LABEL[voice.state]} <span className="text-muted-foreground">⌘⇧D</span>
      </TooltipContent>
    </Tooltip>
  );
}
