import { MAX_UPLOAD_BYTES, type Attachment, type Upload } from "@clots/contracts";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** Matches the UUID format used for stored attachment ids. */
export const ATTACHMENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The folder inside a bot's `attachments/` directory that stores metadata for pre-uploaded files. */
const META_DIRECTORY = ".meta";

/** How long an upload waits for the message that links it. After that time, no message comes. */
const ABANDONED_UPLOAD_AGE_MS = 24 * 60 * 60 * 1000;

/** Default name when a client sends an empty or invalid filename. */
const FALLBACK_NAME = "file";

/** Default media type when a client omits or sends an empty `Content-Type`. */
const FALLBACK_MEDIA_TYPE = "application/octet-stream";

/** Stored metadata for an attachment uploaded via `POST /attachments/:botId`. */
interface StoredAttachmentMeta {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
  readonly fileName: string;
}

/** An attachment stored in a bot's `attachments/` directory, ready to link to a message. */
export interface SavedAttachment {
  readonly path: string;
  readonly attachment: Attachment;
  /** Present when the file came from an inline base64 upload, avoiding a disk re-read for inline images. */
  readonly base64?: string;
}

/** Strips directory parts and replaces empty or dot names so a client cannot inject paths into the display name. */
const cleanDisplayName = (name: string) => {
  // Replace Windows separators too so a client on Windows cannot smuggle a path into `basename`.
  const leaf = basename(name.replaceAll("\\", "/")).trim();
  if (leaf === "" || leaf === "." || leaf === "..") {
    return FALLBACK_NAME;
  }

  return leaf;
};

/** Keeps only filename-safe characters for the stored disk filename. */
const safeFileName = (name: string) => {
  const cleaned = cleanDisplayName(name).replaceAll(/[^\w.-]+/g, "_");
  if (cleaned === "" || cleaned === "." || cleaned === "..") {
    return FALLBACK_NAME;
  }

  return cleaned;
};

/** Extracts the MIME essence from a `Content-Type` value, stripping parameters such as `; charset=utf-8`. */
export const cleanMediaType = (mediaType: string | undefined) => {
  const essence = mediaType?.split(";")[0]?.trim().toLowerCase() ?? "";

  return essence === "" ? FALLBACK_MEDIA_TYPE : essence;
};

/**
 * Writes raw attachment bytes into the bot's `attachments/` directory and optionally records a
 * metadata sidecar in `attachments/.meta/<id>.json` so `SendMessage` can later link the upload by id.
 * The sidecar exists only while no message links the upload.
 */
export const saveAttachment = (
  workingDirectory: string,
  bytes: Uint8Array,
  name: string,
  mediaType: string | undefined,
  options: {
    readonly writeMeta?: boolean;
    readonly base64?: string;
  } = {},
): SavedAttachment => {
  const id = crypto.randomUUID();
  const directory = join(workingDirectory, "attachments");
  mkdirSync(directory, { recursive: true });

  const displayName = cleanDisplayName(name);
  const fileName = `${id}-${safeFileName(displayName)}`;
  const path = join(directory, fileName);
  writeFileSync(path, bytes);

  const attachment: Attachment = {
    id,
    name: displayName,
    mediaType: cleanMediaType(mediaType),
    size: bytes.length,
  };

  if (options.writeMeta) {
    const metaDirectory = join(directory, META_DIRECTORY);
    mkdirSync(metaDirectory, { recursive: true });
    const meta: StoredAttachmentMeta = { ...attachment, fileName };
    writeFileSync(join(metaDirectory, `${id}.json`), JSON.stringify(meta));
  }

  return {
    path,
    attachment,
    ...(options.base64 === undefined ? {} : { base64: options.base64 }),
  };
};

/** Saves legacy base64 uploads sent inline on `SendMessage` into the bot's `attachments/` directory. */
export const saveUploads = (
  workingDirectory: string,
  uploads: ReadonlyArray<Upload>,
): ReadonlyArray<SavedAttachment> =>
  uploads.map((upload) =>
    saveAttachment(
      workingDirectory,
      Buffer.from(upload.data, "base64"),
      upload.name,
      upload.mediaType,
      { base64: upload.data },
    ),
  );

/**
 * Resolves a pre-uploaded attachment id strictly inside the bot's `attachments/` directory.
 * Returns `undefined` when the id is malformed, does not belong to this bot, or fails path checks.
 */
export const resolveUploadedAttachment = (
  workingDirectory: string,
  attachmentId: string,
): SavedAttachment | undefined => {
  if (!ATTACHMENT_ID_PATTERN.test(attachmentId)) {
    return undefined;
  }

  const directory = resolve(join(workingDirectory, "attachments"));
  const metaPath = join(directory, META_DIRECTORY, `${attachmentId}.json`);

  try {
    const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as Partial<StoredAttachmentMeta>;
    if (
      parsed.id !== attachmentId ||
      typeof parsed.name !== "string" ||
      typeof parsed.mediaType !== "string" ||
      typeof parsed.fileName !== "string"
    ) {
      return undefined;
    }

    // Verify the referenced filename is a plain entry inside `attachments/` prefixed with this id.
    if (
      basename(parsed.fileName) !== parsed.fileName ||
      !parsed.fileName.startsWith(`${attachmentId}-`)
    ) {
      return undefined;
    }

    const filePath = join(directory, parsed.fileName);
    const stats = statSync(filePath);
    if (!stats.isFile() || stats.size > MAX_UPLOAD_BYTES) {
      return undefined;
    }

    return {
      path: filePath,
      attachment: {
        id: attachmentId,
        name: cleanDisplayName(parsed.name),
        mediaType: cleanMediaType(parsed.mediaType),
        size: stats.size,
      },
    };
  } catch {
    return undefined;
  }
};

/**
 * Claims all valid pre-uploaded attachment ids of a bot for one message, ignoring duplicates and
 * invalid or foreign ids. A claim removes the metadata sidecar, so no later message can link or
 * remove the same file.
 */
export const claimUploadedAttachments = (
  workingDirectory: string,
  attachmentIds: ReadonlyArray<string>,
): ReadonlyArray<SavedAttachment> => {
  const seen = new Set<string>();
  const resolved: Array<SavedAttachment> = [];

  for (const id of attachmentIds) {
    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    const attachment = resolveUploadedAttachment(workingDirectory, id);
    if (attachment === undefined) {
      continue;
    }

    rmSync(join(workingDirectory, "attachments", META_DIRECTORY, `${id}.json`));
    resolved.push(attachment);
  }

  return resolved;
};

/**
 * Removes the uploads of a bot that no message claimed in time. The operator gave up on the send,
 * or the send failed after the upload, so no message will link these files.
 */
export const removeAbandonedUploads = (workingDirectory: string) => {
  const metaDirectory = join(workingDirectory, "attachments", META_DIRECTORY);

  for (const metaName of readdirSync(metaDirectory)) {
    const metaPath = join(metaDirectory, metaName);
    if (Date.now() - statSync(metaPath).mtimeMs < ABANDONED_UPLOAD_AGE_MS) {
      continue;
    }

    const abandoned = resolveUploadedAttachment(workingDirectory, basename(metaName, ".json"));
    if (abandoned !== undefined) {
      rmSync(abandoned.path);
    }

    rmSync(metaPath);
  }
};

/** Finds the stored file path for a bot's attachment id so `GET /attachments/:botId/:attachmentId` can serve it. */
export const findAttachmentFile = (workingDirectory: string, attachmentId: string) => {
  if (!ATTACHMENT_ID_PATTERN.test(attachmentId)) {
    return undefined;
  }

  const directory = resolve(join(workingDirectory, "attachments"));

  try {
    const fileName = readdirSync(directory).find(
      (name) =>
        name === attachmentId ||
        name.startsWith(`${attachmentId}-`) ||
        name.startsWith(`${attachmentId}.`),
    );

    if (fileName === undefined) {
      return undefined;
    }

    const filePath = resolve(join(directory, fileName));
    if (dirname(filePath) !== directory) {
      return undefined;
    }

    return filePath;
  } catch {
    return undefined;
  }
};
