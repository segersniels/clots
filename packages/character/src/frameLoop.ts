/** One animated character on the page. */
export interface Animated {
  /** Draws at 60 fps while it moves, for the one large character of a screen. */
  smooth?: boolean;
  /** Draws one frame. Without focus, an idle character does not breathe or blink. */
  draw(now: number, focused: boolean): void;
  /** Checks whether the character still moves: it works, waits, or has not reached its resting pose. */
  moves(): boolean;
  /** Holds the idle breath while the window has no focus. */
  pause(): void;
  /** Takes up the motion again when the window gets focus back or the page shows again. */
  resume(): void;
  /** Tells when a resting character moves again by itself, such as for a blink. */
  nextMove(): number;
}

/** How the window shows the characters. A hidden page counts as not focused, and nothing on it moves. */
type WindowState = "focused" | "unfocused" | "hidden";

/** Tells the loop what the platform knows: how the window shows the characters, and whether the operator wants less motion. */
export interface CharacterWindow {
  /** Reads how the window shows the characters now. */
  state(): WindowState;
  /** Calls back when the state can have changed. The returned function stops that. */
  watch(onChange: () => void): () => void;
  /** Checks whether the operator asked the system for less motion. */
  prefersReducedMotion(): boolean;
}

let reducedMotionQuery: MediaQueryList | undefined;

/** The window of a browser. A hidden page counts as hidden, and a visible window without focus as not focused. */
const browserWindow: CharacterWindow = {
  state() {
    if (document.visibilityState !== "visible") {
      return "hidden";
    }

    return document.hasFocus() ? "focused" : "unfocused";
  },
  watch(onChange) {
    addEventListener("focus", onChange);
    addEventListener("blur", onChange);
    document.addEventListener("visibilitychange", onChange);

    return () => {
      removeEventListener("focus", onChange);
      removeEventListener("blur", onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  },
  prefersReducedMotion() {
    reducedMotionQuery ??= matchMedia("(prefers-reduced-motion: reduce)");

    return reducedMotionQuery.matches;
  },
};

let host = browserWindow;
let unwatch: (() => void) | undefined;

/** Replaces the browser window with the window of another platform. Call it before the first character shows. */
export function setCharacterWindow(window: CharacterWindow) {
  host = window;
}

/**
 * The time between two frames, so moving characters draw at 30 fps at most. Each frame makes the
 * browser style, lay out and paint the page again, and a higher rate slows the other animations.
 */
const FRAME_MS = 1000 / 30;

/** The time between two frames while a smooth character moves. */
const SMOOTH_FRAME_MS = 1000 / 60;

/** How long before a frame is due the loop asks the browser for it, so a late timer does not miss the screen refresh. */
const FRAME_LEAD_MS = 5;

const animated = new Set<Animated>();
let frame = 0;
let frameTimer: ReturnType<typeof setTimeout> | undefined;
let lastDraw = -Infinity;
let frameMs = FRAME_MS;
let windowState: WindowState = "hidden";

/** Checks whether the operator asked the system for less motion. */
export function prefersReducedMotion() {
  return host.prefersReducedMotion();
}

/**
 * Asks for a frame at a given time. A timer waits until shortly before that time, so the page
 * does no work on the screen refreshes in between.
 */
function schedule(due: number) {
  clearTimeout(frameTimer);
  frameTimer = undefined;
  cancelAnimationFrame(frame);
  frame = 0;

  const wait = due - performance.now() - FRAME_LEAD_MS;

  // React Native runs a timer only on a screen refresh. For a wait this short, a timer would skip a frame.
  if (wait < SMOOTH_FRAME_MS) {
    frame = requestAnimationFrame(tick);

    return;
  }

  frameTimer = setTimeout(() => {
    frameTimer = undefined;
    frame = requestAnimationFrame(tick);
  }, wait);
}

/**
 * Starts the loop when it is stopped and the page shows. A character calls it when it starts to
 * move, such as a bot that starts to work or a character that gets a new shape.
 */
export function wake() {
  if (frame === 0 && windowState !== "hidden") {
    schedule(lastDraw + frameMs);
  }
}

/** Pauses the idle breaths when the window loses focus, stops everything on a hidden page, and takes up the motion again on focus. */
function followWindow() {
  const previous = windowState;
  windowState = host.state();

  if (windowState === previous) {
    return;
  }

  if (previous === "focused") {
    for (const item of animated) {
      item.pause();
    }
  }

  if (windowState === "hidden") {
    clearTimeout(frameTimer);
    frameTimer = undefined;
    cancelAnimationFrame(frame);
    frame = 0;

    return;
  }

  // Changes that arrived while the characters did not draw show at once and do not replay.
  if (previous === "hidden" || windowState === "focused") {
    for (const item of animated) {
      item.resume();
    }
  }

  wake();
}

/**
 * Draws one frame and plans the next one. Resting characters cost nothing, so the loop stops when
 * no character moves, and starts again for the next blink.
 */
function tick(now: number) {
  // The browser can run a requested frame at once with the time of the last screen refresh.
  if (now - lastDraw < frameMs - FRAME_LEAD_MS) {
    frame = requestAnimationFrame(tick);

    return;
  }

  const focused = windowState === "focused";
  let moving = false;
  frame = 0;
  lastDraw = now;
  frameMs = FRAME_MS;

  for (const item of animated) {
    // Without focus, a resting character keeps its pose until the window gets focus back.
    if (focused || item.moves()) {
      item.draw(now, focused);
    }

    if (item.moves()) {
      moving = true;
      frameMs = item.smooth ? SMOOTH_FRAME_MS : frameMs;
    }
  }

  if (moving) {
    schedule(now + frameMs);

    return;
  }

  // Without focus, no character blinks, so the loop stays stopped until a character wakes it.
  if (!focused) {
    return;
  }

  let nextMove = Infinity;
  for (const item of animated) {
    nextMove = Math.min(nextMove, item.nextMove());
  }

  if (nextMove < Infinity) {
    schedule(nextMove);
  }
}

/** Adds a character to the shared frame loop. The returned function removes it again. */
export function animate(item: Animated) {
  // All characters share one loop and one set of window listeners, however many the page shows.
  if (animated.size === 0) {
    unwatch = host.watch(followWindow);
    windowState = host.state();
  }

  animated.add(item);
  wake();

  return () => {
    animated.delete(item);
    if (animated.size === 0) {
      unwatch?.();
    }
  };
}
