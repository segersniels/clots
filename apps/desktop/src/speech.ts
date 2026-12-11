import type { TranscriptionResult } from "@clots/contracts";
import { app } from "electron";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** The sample rate of the recordings that the composer sends. */
const SAMPLE_RATE = 16_000;

/** The longest recording that the app takes: ten minutes. A page cannot make the helper read more. */
const MAX_SAMPLES = SAMPLE_RATE * 60 * 10;

/** The first preparation of a language downloads Apple's model, which can take minutes. */
const PREPARE_TIMEOUT_MS = 10 * 60_000;

/** The transcription is faster than real time, so a recording never needs more than this. */
const TRANSCRIBE_TIMEOUT_MS = 5 * 60_000;

/** The helper's exit code when Apple has no model for the language. See `native/speech.swift`. */
const UNSUPPORTED_LOCALE = 2;

/** The helper's exit code when this Mac has no speech transcription. */
const UNAVAILABLE = 3;

/** The helper sits next to the app's executable, as `notification-status` does. A build from source has none. */
const helper = join(dirname(process.execPath), "clots-speech");

/** Runs the helper and reads the value that it prints. A failure carries the helper's exit code. */
const runHelper = (args: ReadonlyArray<string>, timeout: number) =>
  new Promise<{ readonly value: string } | { readonly code: number }>((resolve) => {
    execFile(helper, [...args], { timeout }, (error, stdout) => {
      if (error !== null) {
        resolve({ code: typeof error.code === "number" ? error.code : 1 });

        return;
      }

      try {
        resolve({ value: String((JSON.parse(stdout) as { value: unknown }).value) });
      } catch {
        resolve({ code: 1 });
      }
    });
  });

/** The languages that this Mac has a speech model for. Only a definite answer is kept, so a failed check runs again. */
let locales: ReadonlyArray<string> | undefined;

/** Reads the languages that the helper supports. The helper needs macOS 26 or later. */
const supportedLocales = async () => {
  if (locales !== undefined) {
    return locales;
  }

  const macOs26 = Number.parseInt(process.getSystemVersion(), 10) >= 26;

  if (process.platform !== "darwin" || !macOs26 || !existsSync(helper)) {
    locales = [];

    return locales;
  }

  const result = await runHelper(["available"], 10_000);

  if ("value" in result) {
    locales = result.value.split(",").filter((locale) => locale !== "");
  } else if (result.code === UNAVAILABLE) {
    locales = [];
  }

  return locales ?? [];
};

/** Takes the language part of a tag, such as `nl` of `nl-BE`. */
const language = (tag: string) => tag.toLowerCase().split(/[-_]/)[0];

/**
 * Picks the language to transcribe in: the first language of the Mac that Apple has a model for.
 * The helper then resolves it to the model's own locale, such as `nl-NL` for `nl-BE`.
 */
const pickLocale = async () => {
  const available = await supportedLocales();
  const preferred = app.getPreferredSystemLanguages();

  return preferred.find((tag) => available.some((locale) => language(locale) === language(tag)));
};

/** The preparation that runs or ran. A failed one is forgotten, so the next recording tries again. */
let preparation: Promise<{ readonly locale: string } | TranscriptionResult> | undefined;

/** Resolves the language and makes sure that its model is on this Mac. */
const prepare = () => {
  preparation ??= (async () => {
    const tag = await pickLocale();

    if (tag === undefined) {
      return { ok: false, code: "unsupported-locale" } as const;
    }

    const result = await runHelper(["prepare", tag], PREPARE_TIMEOUT_MS);

    if ("value" in result) {
      return { locale: result.value };
    }

    preparation = undefined;

    return {
      ok: false,
      code: result.code === UNSUPPORTED_LOCALE ? "unsupported-locale" : "failed",
    } as const;
  })();

  return preparation;
};

/** Writes 16 kHz mono samples as a 16-bit WAV file, which AVAudioFile reads. */
const encodeWav = (samples: Float32Array) => {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(samples.length * 2, 40);

  samples.forEach((sample, index) => {
    const clamped = Number.isFinite(sample) ? Math.max(-1, Math.min(1, sample)) : 0;
    wav.writeInt16LE(Math.round(clamped * 0x7fff), 44 + index * 2);
  });

  return wav;
};

/** Checks whether this Mac turns speech into text. */
export const speechAvailable = async () => (await supportedLocales()).length > 0;

/** Starts the preparation while the operator speaks, so the transcription does not wait for a download. */
export const prepareSpeech = async () => {
  if (await speechAvailable()) {
    await prepare();
  }
};

/** Turns a recording into text. The recording comes from a page, so the app checks it first. */
export const transcribe = async (pcm: unknown): Promise<TranscriptionResult> => {
  if (!(pcm instanceof Float32Array) || pcm.length === 0 || pcm.length > MAX_SAMPLES) {
    return { ok: false, code: "failed" };
  }

  if (!(await speechAvailable())) {
    return { ok: false, code: "unavailable" };
  }

  const prepared = await prepare();

  if (!("locale" in prepared)) {
    return prepared;
  }

  const folder = await mkdtemp(join(tmpdir(), "clots-speech-"));
  const file = join(folder, "recording.wav");

  try {
    await writeFile(file, encodeWav(pcm));
    const result = await runHelper(["transcribe", prepared.locale, file], TRANSCRIBE_TIMEOUT_MS);

    return "value" in result ? { ok: true, text: result.value } : { ok: false, code: "failed" };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
