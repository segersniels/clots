import { prefersReducedMotion } from "./frameLoop.ts";
import {
  MAX_LOBES,
  NO_FIT,
  SHAPE_GEOMETRY,
  shapeFit,
  type CharacterShape,
  type Lobe,
  type ShapeFit,
} from "./traits.ts";

/** States what the character does now. The motion shows it, so a list needs no spinner. */
export type CharacterMood = "idle" | "working" | "waiting";

/** A point that the eyes look at, from -1 to 1 on each axis, relative to the center of the character. */
export interface Gaze {
  x: number;
  y: number;
}

/** The props that change the motion between two React renders. */
export interface MotionProps {
  shape: CharacterShape;
  mood: CharacterMood;
  gaze: Gaze | undefined;
  /** Scales the art to fill its box. A character that can be selected keeps room for its ring instead. */
  fitted: boolean;
  /** Counts the hops that the character was asked for. Each new count makes it hop once. */
  hops: number;
}

const MORPH_MS = 720;
const HOP_MS = 700;
const BLINK_MS = 160;

/** How far the pupils move from the center of the eye position, in box units. */
const EYE_REACH = { x: 3.4, y: 3 };

/** The distance to their target, in box units, below which the eyes count as arrived. */
const GAZE_REST = 0.05;

/** Where the parts of a character are in one frame, in box units. */
export interface Pose {
  /** The lobes and then the droplet of a working character. A radius of 0 hides a circle. */
  circles: Lobe[];
  /** The squash and the hop. They pivot on the bottom of the art, so the character stands on the ground. */
  scaleX: number;
  scaleY: number;
  lift: number;
  fit: ShapeFit;
  /** The center and the radii of the sheen. It turns -35 degrees around its center. */
  sheen: { x: number; y: number; rx: number; ry: number };
  /** The point between the eyes, the distance between them and the radii of one eye. */
  eyes: { x: number; y: number; gap: number; rx: number; ry: number };
}

/** Pads a shape to the same lobe count as the others. The extra lobes hide inside the body. */
export function paddedLobes(shape: CharacterShape): Lobe[] {
  const lobes = [...SHAPE_GEOMETRY[shape].lobes];
  const [cx, cy] = lobes[0]!;

  while (lobes.length < MAX_LOBES) {
    lobes.push([cx, cy, 0]);
  }

  return lobes;
}

/** Finds the lobe that carries the sheen, so the sheen never sits between the eyes. */
function sheenLobeOf(shape: CharacterShape): Lobe {
  const { lobes, sheenLobe = 0 } = SHAPE_GEOMETRY[shape];

  return lobes[sheenLobe]!;
}

/** The blur alpha at which the goo filter cuts off the edge of the body. */
export const GOO_CUTOFF = 0.42;

/**
 * Works out how hard the goo filter cuts off the edge, from the width of the art in device pixels.
 * The edge ramp spans about one device pixel. A fixed sharpness looks jagged at sidebar sizes.
 */
export function gooSharpness(pixels: number) {
  return pixels > 0 ? Math.min(24, Math.max(3, pixels / 8)) : 24;
}

/** Eases toward 1 with a small overshoot, so lobes wobble like liquid when they settle. */
const springEase = (t: number) => 1 - Math.exp(-6.5 * t) * Math.cos(10.5 * t);

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/**
 * Works out the pose of one character for every frame: the morph, the hop, the droplet, the blink
 * and the look. It draws nothing, so each client draws the pose with its own renderer.
 */
export class CharacterPose {
  /** Shifts the motion in time, so two characters do not move in step. */
  readonly phase = Math.random() * 10;

  private shape: CharacterShape;
  private fromLobes: Lobe[];
  private toLobes: Lobe[];
  private fromEyes: readonly number[];
  private toEyes: readonly number[];
  private fromSheenLobe: Lobe;
  private toSheenLobe: Lobe;
  private fromFit: ShapeFit;
  private toFit: ShapeFit;
  private morphStart = -Infinity;
  private hopStart = -Infinity;
  private hops: number;
  private blinkStart = -Infinity;
  private nextBlink = performance.now() + 1200 + Math.random() * 3000;
  private gaze = { x: 0, y: 0 };
  private atRest = false;

  constructor(private readonly props: () => MotionProps) {
    this.shape = props().shape;
    this.hops = props().hops;
    this.fromLobes = this.toLobes = paddedLobes(this.shape);
    this.fromEyes = this.toEyes = SHAPE_GEOMETRY[this.shape].eyes;
    this.fromSheenLobe = this.toSheenLobe = sheenLobeOf(this.shape);
    this.fromFit = this.toFit = this.fitOf(this.shape);
  }

  /** Takes the shape and hops that changed while the character did not draw. They show at once and do not replay. */
  resume() {
    const { shape, hops } = this.props();
    this.hops = hops;

    if (shape !== this.shape) {
      this.startMorph(shape, performance.now(), true);
    }
  }

  /** Checks whether the character still has to draw: it is not idle, or it has not settled yet. */
  moves() {
    return this.props().mood !== "idle" || !this.atRest;
  }

  /** Tells when a resting character blinks next. With reduced motion, it never moves by itself. */
  nextMove() {
    return prefersReducedMotion() ? Infinity : this.nextBlink;
  }

  /** Checks whether the character breathes as an idle one. A working or waiting character breathes in its pose. */
  breathesIdle() {
    return this.props().mood === "idle" && !prefersReducedMotion();
  }

  /** Works out the pose of one frame. A character that rests in the pose of its last frame gives none. */
  frame(now: number, focused: boolean): Pose | undefined {
    const { shape, mood, gaze, hops } = this.props();
    const reduced = prefersReducedMotion();
    // An idle character without focus goes straight to its resting pose and stays there.
    const still = reduced || (!focused && mood === "idle");
    const t = now / 1000 + this.phase;

    if (shape !== this.shape) {
      this.startMorph(shape, now, reduced);
    }

    if (hops !== this.hops) {
      this.hops = hops;
      if (!reduced) {
        this.hopStart = now;
      }
    }

    // An idle character only draws for a blink or a look, so a page of idle characters costs almost no drawing.
    const target = this.aim(t, mood, gaze);
    const settled =
      mood === "idle" &&
      now - this.morphStart >= MORPH_MS &&
      now - this.hopStart >= HOP_MS &&
      now - this.blinkStart >= BLINK_MS &&
      (still || now <= this.nextBlink) &&
      Math.hypot(target.x - this.gaze.x, target.y - this.gaze.y) < GAZE_REST;

    if (settled && this.atRest) {
      return undefined;
    }

    this.atRest = settled;

    const lobes = this.lobesAt(now);
    const [eyeX, eyeY, eyeGap] = this.eyesAt(now);
    const [bodyX, bodyY, bodyR] = lobes[0]!;

    // A working character has a droplet that rolls around the edge of its body.
    const dropletAngle = reduced ? -0.8 : t * 2.4;
    const droplet: Lobe =
      mood === "working"
        ? [
            bodyX + Math.cos(dropletAngle) * bodyR * 0.98,
            bodyY + Math.sin(dropletAngle) * bodyR * 0.98,
            Math.max(5.5, bodyR * 0.22),
          ]
        : [bodyX, bodyY, 0];

    const circles = [...lobes, droplet].map(([cx, cy, r], index): Lobe => {
      const isSideLobe = index > 0 && index < MAX_LOBES && r > 0;
      const wobble =
        !reduced && mood === "working" && isSideLobe ? Math.sin(t * 3 + index * 1.9) * 1.6 : 0;

      return [cx + wobble, cy - wobble * 0.7, r];
    });

    const { scaleX, scaleY, lift } = reduced
      ? { scaleX: 1, scaleY: 1, lift: 0 }
      : this.bounce(now, mood);

    const [lightX, lightY, lightR] = this.sheenLobeAt(now);
    const sheen = {
      x: lightX - lightR * 0.42,
      y: lightY - lightR * 0.48,
      rx: lightR * 0.2,
      ry: lightR * 0.11,
    };

    return {
      circles,
      scaleX,
      scaleY,
      lift,
      fit: this.fitAt(now),
      sheen,
      eyes: this.eyesPose(now, eyeX, eyeY, eyeGap, target, still, mood),
    };
  }

  private startMorph(shape: CharacterShape, now: number, reduced: boolean) {
    this.fromLobes = this.lobesAt(now);
    this.fromEyes = this.eyesAt(now);
    this.toLobes = paddedLobes(shape);
    this.toEyes = SHAPE_GEOMETRY[shape].eyes;
    this.fromSheenLobe = this.sheenLobeAt(now);
    this.toSheenLobe = sheenLobeOf(shape);
    this.fromFit = this.fitAt(now);
    this.toFit = this.fitOf(shape);
    this.shape = shape;
    this.atRest = false;

    if (reduced) {
      return;
    }

    this.morphStart = now;
    this.hopStart = now;
  }

  private morphProgress(now: number) {
    const t = (now - this.morphStart) / MORPH_MS;

    return t >= 1 ? 1 : springEase(t);
  }

  private lobesAt(now: number): Lobe[] {
    const progress = this.morphProgress(now);

    return this.toLobes.map(([cx, cy, r], index) => {
      const [fromX, fromY, fromR] = this.fromLobes[index]!;

      return [
        lerp(fromX, cx, progress),
        lerp(fromY, cy, progress),
        Math.max(0, lerp(fromR, r, progress)),
      ];
    });
  }

  private fitOf(shape: CharacterShape) {
    return this.props().fitted ? shapeFit(shape) : NO_FIT;
  }

  private fitAt(now: number): ShapeFit {
    const progress = this.morphProgress(now);

    return {
      x: lerp(this.fromFit.x, this.toFit.x, progress),
      y: lerp(this.fromFit.y, this.toFit.y, progress),
      scale: lerp(this.fromFit.scale, this.toFit.scale, progress),
      bottom: lerp(this.fromFit.bottom, this.toFit.bottom, progress),
    };
  }

  private eyesAt(now: number) {
    const progress = this.morphProgress(now);

    return this.toEyes.map((value, index) => lerp(this.fromEyes[index]!, value, progress)) as [
      number,
      number,
      number,
    ];
  }

  /** Moves the sheen from the lobe of the old shape to the lobe of the new one, so it never jumps. */
  private sheenLobeAt(now: number): Lobe {
    const progress = this.morphProgress(now);
    const [fromX, fromY, fromR] = this.fromSheenLobe;
    const [toX, toY, toR] = this.toSheenLobe;

    return [lerp(fromX, toX, progress), lerp(fromY, toY, progress), lerp(fromR, toR, progress)];
  }

  /** Breathes while the character works or waits, and hops after a shape change or on a loop while it waits. */
  private bounce(now: number, mood: CharacterMood) {
    const t = now / 1000 + this.phase;
    const breath = mood === "idle" ? 0 : Math.sin(t * 1.85);
    let scaleX = 1 - breath * 0.012;
    let scaleY = 1 + breath * 0.022;
    let lift = 0;

    const hopT = (now - this.hopStart) / HOP_MS;
    const waitingCycle = mood === "waiting" ? (t % 2.6) / 2.6 : -1;
    const p = hopT >= 0 && hopT < 1 ? hopT * 0.42 : waitingCycle;

    // A hop is a squash, a jump and a squash on landing.
    if (p >= 0 && p < 0.06) {
      const k = Math.sin((p / 0.06) * Math.PI);
      scaleY -= k * 0.08;
      scaleX += k * 0.06;
    } else if (p >= 0.06 && p < 0.3) {
      const k = Math.sin(((p - 0.06) / 0.24) * Math.PI);
      lift = k * 11;
      scaleY += k * 0.06;
      scaleX -= k * 0.04;
    } else if (p >= 0.3 && p < 0.38) {
      const k = Math.sin(((p - 0.3) / 0.08) * Math.PI);
      scaleY -= k * 0.09;
      scaleX += k * 0.07;
    }

    return { scaleX, scaleY, lift };
  }

  /** Works out where the eyes look, in box units from their resting place. */
  private aim(t: number, mood: CharacterMood, gaze: Gaze | undefined): Gaze {
    if (gaze !== undefined) {
      return { x: gaze.x * EYE_REACH.x, y: gaze.y * EYE_REACH.y };
    }

    // A waiting character looks right at the operator.
    if (mood === "waiting") {
      return { x: 0, y: 0.6 };
    }

    // A working character watches its droplet.
    if (mood === "working") {
      return { x: Math.cos(t * 2.4) * 2.6, y: Math.sin(t * 2.4) * 2.2 };
    }

    return { x: 0, y: 0 };
  }

  /** Moves the look toward its target and works out the eyes, with a blink now and then. */
  private eyesPose(
    now: number,
    x: number,
    y: number,
    gap: number,
    target: Gaze,
    still: boolean,
    mood: CharacterMood,
  ) {
    const ease = still ? 1 : 0.14;
    this.gaze.x += (target.x - this.gaze.x) * ease;
    this.gaze.y += (target.y - this.gaze.y) * ease;

    if (!still && now > this.nextBlink) {
      this.blinkStart = now;
      this.nextBlink = now + 2400 + Math.random() * 4200;
    }

    const blinkT = (now - this.blinkStart) / BLINK_MS;
    const blink = blinkT >= 0 && blinkT < 1 ? Math.sin(blinkT * Math.PI) : 0;
    const radius = (gap / 12) * 4.3 * (mood === "waiting" ? 1.12 : 1);

    return {
      x: x + this.gaze.x,
      y: y + this.gaze.y,
      gap,
      rx: radius,
      ry: radius * 1.25 * (1 - blink * 0.88),
    };
  }
}
