import { CharacterPose, GOO_CUTOFF, gooSharpness, type MotionProps } from "./CharacterPose.ts";
import type { Animated } from "./frameLoop.ts";

/** The squash of an idle breath. The browser animates it, so an idle character costs no drawing. */
const IDLE_BREATH: Keyframe[] = [
  { transform: "scale(1.012, 0.978)" },
  { transform: "scale(0.988, 1.022)" },
];

/** The length of half an idle breath, in or out. */
const IDLE_BREATH_MS = 1700;

/** Builds the goo filter matrix. A higher sharpness gives a harder edge. */
export function gooMatrix(sharpness: number) {
  return `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${sharpness} ${-sharpness * GOO_CUTOFF}`;
}

/**
 * Moves the parts of one rendered character every frame. It writes SVG attributes directly, so
 * React renders the character only when its props change.
 */
export class CharacterMotion implements Animated {
  private readonly layers: Array<{ grow: number; circles: SVGCircleElement[] }>;
  private readonly root: SVGGElement;
  private readonly sheen: SVGEllipseElement;
  private readonly eyes: SVGEllipseElement[];
  private readonly pose: CharacterPose;
  private readonly idleBreath: Animation;

  constructor(
    private readonly box: HTMLElement,
    props: () => MotionProps,
  ) {
    const svg = box.querySelector("svg")!;
    this.layers = [...svg.querySelectorAll<SVGGElement>("g[data-grow]")].map((group) => ({
      grow: Number(group.dataset.grow),
      circles: [...group.querySelectorAll("circle")],
    }));
    this.root = svg.querySelector("g[data-root]")!;
    this.sheen = svg.querySelector("ellipse[data-sheen]")!;
    this.eyes = [...svg.querySelectorAll<SVGEllipseElement>("ellipse[data-eye]")];

    const pixels = svg.getBoundingClientRect().width * devicePixelRatio;
    svg
      .querySelector("feColorMatrix[data-goo]")!
      .setAttribute("values", gooMatrix(gooSharpness(pixels)));

    this.pose = new CharacterPose(props);

    // The character breathes from the ground. The hint keeps the body on its own layer, so a breath does not paint it again.
    box.style.transformOrigin = "50% 100%";
    box.style.willChange = "transform";
    this.idleBreath = box.animate(IDLE_BREATH, {
      duration: IDLE_BREATH_MS,
      direction: "alternate",
      iterations: Infinity,
      easing: "ease-in-out",
      delay: -this.pose.phase * 1000,
    });
    this.idleBreath.cancel();
  }

  /** Draws the resting pose once, for a character that never moves. Such a character needs no layer of its own. */
  drawStill() {
    this.box.style.willChange = "";
    this.draw(performance.now(), false);
  }

  /** Stops the idle breath when the character leaves the page. */
  dispose() {
    this.idleBreath.cancel();
  }

  /** Pauses the idle breath where it is, so it continues from the same pose and does not jump. */
  pause() {
    if (this.idleBreath.playState === "running") {
      this.idleBreath.pause();
    }
  }

  resume() {
    this.pose.resume();
  }

  moves() {
    return this.pose.moves();
  }

  nextMove() {
    return this.pose.nextMove();
  }

  draw(now: number, focused: boolean) {
    const breathesIdle = this.pose.breathesIdle();
    if (breathesIdle && focused && this.idleBreath.playState !== "running") {
      this.idleBreath.play();
    }

    // A paused breath still holds its squash, so a mood change while the window had no focus also ends it.
    if (!breathesIdle && this.idleBreath.playState !== "idle") {
      this.idleBreath.cancel();
    }

    const pose = this.pose.frame(now, focused);
    if (pose === undefined) {
      return;
    }

    for (const { grow, circles } of this.layers) {
      pose.circles.forEach(([cx, cy, r], index) => {
        const circle = circles[index]!;

        circle.setAttribute("cx", String(cx));
        circle.setAttribute("cy", String(cy));
        circle.setAttribute("r", String(r > 0 ? r + grow : 0));
      });
    }

    const { fit, scaleX, scaleY, lift, sheen, eyes } = pose;
    this.root.setAttribute(
      "transform",
      `translate(50 ${fit.bottom - lift}) scale(${scaleX} ${scaleY}) translate(-50 -${fit.bottom}) ` +
        `translate(50 50) scale(${fit.scale}) translate(${-fit.x} ${-fit.y})`,
    );

    this.sheen.setAttribute("cx", String(sheen.x));
    this.sheen.setAttribute("cy", String(sheen.y));
    this.sheen.setAttribute("rx", String(sheen.rx));
    this.sheen.setAttribute("ry", String(sheen.ry));
    this.sheen.setAttribute("transform", `rotate(-35 ${sheen.x} ${sheen.y})`);

    this.eyes.forEach((eye, index) => {
      const side = index === 0 ? -1 : 1;

      eye.setAttribute("cx", String(eyes.x + side * eyes.gap * 0.5));
      eye.setAttribute("cy", String(eyes.y));
      eye.setAttribute("rx", String(eyes.rx));
      eye.setAttribute("ry", String(eyes.ry));
    });
  }
}
