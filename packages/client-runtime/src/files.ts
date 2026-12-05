import { BOT_FILES_PATH, type BotId } from "@clots/contracts";

/** Formats a file size, for example "2.4 MB". */
export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Matches the files that the thread plays as a video instead of showing them as a picture. */
const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;

/** Undoes the percent encoding that the markdown parser gives a path, such as `%20` for a space. A broken escape keeps the path as written. */
const decodePath = (path: string) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** What the source of a markdown image points at. */
export interface MediaSource {
  /** The source as a plain path: decoded, and without `file://`. */
  readonly path: string;
  /** The file is on the host of the bot, which gives it by its absolute path. The server serves such a file. */
  readonly onHost: boolean;
  /** The thread plays the file as a video. */
  readonly video: boolean;
}

/** Reads the source of an image or a video that a message embeds with markdown image syntax. */
export const readMediaSource = (src: string): MediaSource => {
  const path = decodePath(src.replace(/^file:\/\//, ""));

  return {
    path,
    onHost: path.startsWith("/") && !path.startsWith("//"),
    video: VIDEO_FILE.test(path),
  };
};

/** Builds the address where the server at `origin` serves a file on the host of a bot, also to a phone. */
export const botFileUrl = (origin: string, botId: BotId, path: string) =>
  `${origin}${BOT_FILES_PATH}/${botId}?path=${encodeURIComponent(path)}`;
