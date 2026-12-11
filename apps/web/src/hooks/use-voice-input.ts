import type { TranscriptionResult } from "@clots/contracts";
import { useEffectEvent, useRef, useState } from "react";

import { useMountEffect } from "@/hooks/use-mount-effect";

/** The sample rate that the Mac's speech model takes. The audio context resamples the microphone to it. */
const SAMPLE_RATE = 16_000;

/** A recording shorter than this is a slip of the finger, so it ends without a transcription. */
const MIN_SAMPLES = SAMPLE_RATE * 0.3;

/** Sends each block of microphone samples, mixed to mono, to the page. Its output stays silent. */
const CAPTURE_WORKLET = `
class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const channels = inputs[0];
    if (channels && channels[0]) {
      const mono = new Float32Array(channels[0].length);
      for (const channel of channels) {
        for (let index = 0; index < mono.length; index++) mono[index] += channel[index] / channels.length;
      }
      this.port.postMessage(mono, [mono.buffer]);
    }
    return true;
  }
}
registerProcessor("clots-capture", Capture);
`;

/** The text that a failed transcription shows below the message field. */
const FAILURE_TEXT: Record<Exclude<TranscriptionResult, { ok: true }>["code"], string> = {
  unavailable: "This Mac cannot turn speech into text.",
  "unsupported-locale": "macOS has no speech model for the languages of this Mac.",
  failed: "The voice input did not work. Try again.",
};

/** Asks the Mac app once whether it turns speech into text. A browser and other apps never do. */
let speechCheck: Promise<boolean> | undefined;

const checkSpeech = () => {
  speechCheck ??= (window.clotsApp?.speechAvailable?.() ?? Promise.resolve(false)).catch(
    () => false,
  );

  return speechCheck;
};

/** A recording that runs: the microphone, its audio graph and the samples so far. */
interface Recording {
  readonly stream: MediaStream;
  readonly context: AudioContext;
  readonly chunks: Array<Float32Array>;
}

/** Lets go of the microphone and its audio graph. */
const release = ({ stream, context }: Recording) => {
  for (const track of stream.getTracks()) {
    track.stop();
  }

  void context.close();
};

/** Joins the blocks of a recording into one run of samples. */
const join = (chunks: ReadonlyArray<Float32Array>) => {
  const pcm = new Float32Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;

  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.length;
  }

  return pcm;
};

/** Starts the microphone and collects its samples at 16 kHz. */
const record = async (): Promise<Recording> => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const chunks: Array<Float32Array> = [];
  const worklet = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: "text/javascript" }));

  await context.audioWorklet.addModule(worklet).catch((error: unknown) => {
    release({ stream, context, chunks });

    throw error;
  });
  URL.revokeObjectURL(worklet);

  const capture = new AudioWorkletNode(context, "clots-capture");
  capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => chunks.push(data);
  context.createMediaStreamSource(stream).connect(capture);
  // Chromium runs only a node that leads to the speakers. The node writes silence, so nothing plays.
  capture.connect(context.destination);

  return { stream, context, chunks };
};

/** Where the voice input is: off, listening to the microphone, or waiting for the Mac's text. */
export type VoiceInputState = "idle" | "recording" | "transcribing";

/**
 * Records the operator's voice and turns it into text on this Mac, in the Mac app only. ⌘⇧D starts
 * and stops it, and Escape drops a recording. `onText` gets the text of each recording.
 */
export function useVoiceInput(onText: (text: string) => void) {
  const [available, setAvailable] = useState(false);
  const [state, setState] = useState<VoiceInputState>("idle");
  const [failure, setFailure] = useState<string>();
  const recording = useRef<Recording | undefined>(undefined);
  // Set while the microphone starts, so a stop in that moment ends the recording as soon as it runs.
  const starting = useRef<"run" | "stop" | "cancel" | undefined>(undefined);

  const start = async () => {
    setFailure(undefined);
    setState("recording");
    starting.current = "run";
    // The model downloads while the operator speaks, the first time for a language.
    void window.clotsApp?.prepareSpeech?.().catch(() => undefined);

    const started = await record().then(
      (running) => running,
      () => undefined,
    );
    // A stop or a cancel can come while the microphone starts, which TypeScript does not see across the await.
    const next = starting.current as "run" | "stop" | "cancel" | undefined;
    starting.current = undefined;

    if (started === undefined) {
      setState("idle");
      setFailure(
        "Clots cannot use the microphone. Allow it in System Settings → Privacy & Security → Microphone.",
      );

      return;
    }

    recording.current = started;

    if (next === "stop") {
      void stop();
    } else if (next === "cancel") {
      cancel();
    }
  };

  const stop = async () => {
    const finished = recording.current;

    if (finished === undefined) {
      if (starting.current !== undefined) {
        starting.current = "stop";
      }

      return;
    }

    recording.current = undefined;
    release(finished);
    const pcm = join(finished.chunks);

    if (pcm.length < MIN_SAMPLES) {
      setState("idle");

      return;
    }

    setState("transcribing");
    const result: TranscriptionResult = await (
      window.clotsApp?.transcribe?.(pcm) ?? Promise.resolve({ ok: false, code: "unavailable" })
    ).catch(() => ({ ok: false, code: "failed" }));
    setState("idle");

    if (!result.ok) {
      setFailure(FAILURE_TEXT[result.code]);

      return;
    }

    if (result.text !== "") {
      onText(result.text);
    }
  };

  /** Drops the recording without a transcription. */
  const cancel = () => {
    const dropped = recording.current;

    if (dropped === undefined) {
      if (starting.current !== undefined) {
        starting.current = "cancel";
      }

      return;
    }

    recording.current = undefined;
    release(dropped);
    setState("idle");
  };

  const toggle = () => {
    if (state === "idle") {
      void start();

      return;
    }

    if (state === "recording") {
      void stop();
    }
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!available) {
      return;
    }

    if (event.key === "Escape" && state === "recording") {
      event.preventDefault();
      cancel();

      return;
    }

    const shortcut =
      event.metaKey && event.shiftKey && !event.altKey && event.key.toLowerCase() === "d";

    if (shortcut) {
      event.preventDefault();
      toggle();
    }
  });

  useMountEffect(() => {
    void checkSpeech().then((speech) => setAvailable(speech));

    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);

    return () => {
      window.removeEventListener("keydown", listener);

      // A composer that closes, such as on a switch to another bot, stops the microphone.
      if (recording.current !== undefined) {
        release(recording.current);
      }
    };
  });

  return {
    available,
    state,
    failure,
    toggle,
    dismissFailure: () => setFailure(undefined),
  };
}
