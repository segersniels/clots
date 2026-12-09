import { client } from "./client.ts";

/** The time between two reports to the diagnostics log of the server while the page is visible. */
const REPORT_INTERVAL_MS = 60_000;

/** How long the frame count runs at the end of each period. A constant count would itself keep the page busy. */
const FRAME_SAMPLE_MS = 1000;

/** Counts the frames of one second. A hidden window draws none, so the caller must not ask then. */
const measureFramesPerSecond = () =>
  new Promise<number>((resolve) => {
    const start = performance.now();
    let frames = 0;

    const count = (now: number) => {
      if (now - start >= FRAME_SAMPLE_MS) {
        resolve(Math.round((frames * 1000) / (now - start)));

        return;
      }

      frames++;
      requestAnimationFrame(count);
    };

    requestAnimationFrame(count);
  });

/**
 * Reports the load of this page to the diagnostics log of the server once a minute while visible:
 * the open server streams, the values that arrived, the long main-thread tasks and the frame rate.
 * Hidden tabs pause reporting so they send no idle traffic.
 */
export const startDiagnostics = () => {
  const clientName = crypto.randomUUID().slice(0, 8);
  let longTasks = 0;
  let longTaskMs = 0;
  let reportedUserAgent = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  // Only Chromium reports long tasks. Another browser reports zero.
  let observer: PerformanceObserver | undefined;
  if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
    observer = new PerformanceObserver((list) => {
      for (const task of list.getEntries()) {
        longTasks++;
        longTaskMs += Math.round(task.duration);
      }
    });
    observer.observe({ entryTypes: ["longtask"] });
  }

  const isHidden = () => document.visibilityState === "hidden";

  const report = async () => {
    if (isHidden()) {
      return;
    }

    const framesPerSecond = await measureFramesPerSecond();
    if (isHidden()) {
      return;
    }

    // A lost server gets no report. The next period reports again. Only the first delivered report sends userAgent; later reports send an empty string to stay wire-compatible with Schema.String.
    const delivered = await client
      .reportDiagnostics({
        client: clientName,
        userAgent: reportedUserAgent ? "" : navigator.userAgent,
        hidden: false,
        ...client.readStreamCounts(),
        longTasks,
        longTaskMs,
        framesPerSecond,
      })
      .then(
        () => true,
        () => false,
      );

    if (delivered) {
      reportedUserAgent = true;
    }

    longTasks = 0;
    longTaskMs = 0;
  };

  const stopTimer = () => {
    clearInterval(timer);
    timer = undefined;
  };

  const syncVisibility = () => {
    if (document.visibilityState === "hidden") {
      stopTimer();

      return;
    }

    timer ??= setInterval(() => void report(), REPORT_INTERVAL_MS);
  };

  syncVisibility();
  document.addEventListener("visibilitychange", syncVisibility);

  return () => {
    stopTimer();
    document.removeEventListener("visibilitychange", syncVisibility);
    observer?.disconnect();
  };
};
