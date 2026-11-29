import "@/utils/character-window";

import {
  animate,
  CharacterPose,
  GOO_CUTOFF,
  gooSharpness,
  wake,
  type CharacterMood,
  type Gaze,
  type MotionProps,
  type Pose,
} from "@clots/character/motion";
import { COLOR_HEX } from "@clots/character/traits";
import type { CharacterColor, CharacterShape } from "@clots/character/traits";
import { Blur, Canvas, ColorMatrix, Group, Paint, Path, Skia } from "@shopify/react-native-skia";
import { useEffect, useRef, useState } from "react";
import { PixelRatio, View } from "react-native";
import Animated, { useDerivedValue, useSharedValue } from "react-native-reanimated";

const EYE_COLOR = "#141416";

/** The squash of an idle breath, as the web character has it. */
const IDLE_BREATH = {
  from: { transform: [{ scaleX: 1.012 }, { scaleY: 0.978 }] },
  to: { transform: [{ scaleX: 0.988 }, { scaleY: 1.022 }] },
};

/** The length of half an idle breath, in or out. */
const IDLE_BREATH_MS = 1700;

/** How far the canvas reaches past the box on each side, as a part of the size. A hop and the goo blur need the room. */
const OVERFLOW = 0.25;

/**
 * Draws a clot: round lobes that melt together, with a sheen and a face. It breathes and blinks,
 * morphs when its shape changes and shows its mood with motion. The web character draws the same
 * poses, which come from `@clots/character`.
 */
export function Character({
  shape,
  color,
  mood = "idle",
  size = 36,
  gaze,
  hops = 0,
}: {
  shape: CharacterShape;
  color: CharacterColor;
  mood?: CharacterMood;
  size?: number;
  /** Makes the eyes look at a point. Without it, an idle character looks straight ahead. */
  gaze?: Gaze | undefined;
  /** Counts the hops that the character was asked for, such as one for each save. Each new count makes it hop once. */
  hops?: number;
}) {
  const props = useRef<MotionProps>({ shape, mood, gaze, fitted: true, hops });

  // React draws the first pose only. After that, the motion owns the pose, so a new shape can morph.
  const [firstPose] = useState(() => {
    const first: MotionProps = { shape, mood, gaze, fitted: true, hops };

    return new CharacterPose(() => first).frame(performance.now(), true)!;
  });
  const pose = useSharedValue<Pose>(firstPose);
  const [breathes, setBreathes] = useState(mood === "idle");

  useEffect(() => {
    props.current = { shape, mood, gaze, fitted: true, hops };
  });

  // The loop stops while no character moves, so a change that the motion has to show starts it.
  useEffect(() => {
    wake();
  }, [mood, shape, hops, gaze?.x, gaze?.y]);

  useEffect(() => {
    const motion = new CharacterPose(() => props.current);

    return animate({
      draw(now, focused) {
        setBreathes(motion.breathesIdle());

        const next = motion.frame(now, focused);
        if (next !== undefined) {
          pose.set(next);
        }
      },
      moves: () => motion.moves(),
      nextMove: () => motion.nextMove(),
      // The system stops the breath of an app that does not show.
      pause() {},
      resume: () => motion.resume(),
    });
  }, [pose]);

  const pad = size * OVERFLOW;
  const canvasSize = size + pad * 2;
  const sharpness = gooSharpness(size * PixelRatio.get());

  // Keeps the colors and turns the soft alpha of the blur into a hard edge, so the lobes melt like liquid.
  const gooMatrix = [1, 0, 0, 0, 0].concat(
    [0, 1, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, sharpness, -sharpness * GOO_CUTOFF],
  );

  // The squash and the hop pivot on the bottom of the art, so the character stands on the ground.
  const transform = useDerivedValue(() => {
    const { fit, scaleX, scaleY, lift } = pose.get();

    return [
      { translateX: pad },
      { translateY: pad },
      { scale: size / 100 },
      { translateX: 50 },
      { translateY: fit.bottom - lift },
      { scaleX },
      { scaleY },
      { translateX: -50 },
      { translateY: -fit.bottom },
      { translateX: 50 },
      { translateY: 50 },
      { scale: fit.scale },
      { translateX: -fit.x },
      { translateY: -fit.y },
    ];
  });

  const body = useDerivedValue(() => {
    const builder = Skia.PathBuilder.Make();
    for (const [cx, cy, r] of pose.get().circles) {
      if (r > 0) {
        builder.addCircle(cx, cy, r);
      }
    }

    return builder.detach();
  });

  const sheen = useDerivedValue(() => {
    const { x, y, rx, ry } = pose.get().sheen;

    return Skia.PathBuilder.Make()
      .addOval({ x: x - rx, y: y - ry, width: rx * 2, height: ry * 2 })
      .detach();
  });

  const sheenTransform = useDerivedValue(() => {
    const { x, y } = pose.get().sheen;

    return [
      { translateX: x },
      { translateY: y },
      { rotate: (-35 * Math.PI) / 180 },
      { translateX: -x },
      { translateY: -y },
    ];
  });

  const eyes = useDerivedValue(() => {
    const { x, y, gap, rx, ry } = pose.get().eyes;
    const builder = Skia.PathBuilder.Make();
    for (const side of [-1, 1]) {
      const cx = x + side * gap * 0.5;
      builder.addOval({ x: cx - rx, y: y - ry, width: rx * 2, height: ry * 2 });
    }

    return builder.detach();
  });

  return (
    <View style={{ width: size, height: size }}>
      {/* The breath moves the whole picture from the ground, so the canvas does not draw again for it. */}
      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", top: -pad, left: -pad, width: canvasSize, height: canvasSize },
          { transformOrigin: [canvasSize / 2, pad + size, 0] },
          breathes && {
            animationName: IDLE_BREATH,
            animationDuration: IDLE_BREATH_MS,
            animationIterationCount: "infinite",
            animationDirection: "alternate",
            animationTimingFunction: "ease-in-out",
          },
        ]}
      >
        <Canvas style={{ width: canvasSize, height: canvasSize }}>
          <Group transform={transform}>
            <Group
              layer={
                <Paint>
                  <Blur blur={5} />
                  <ColorMatrix matrix={gooMatrix} />
                </Paint>
              }
            >
              <Path path={body} color={COLOR_HEX[color]} />
            </Group>
            <Group transform={sheenTransform}>
              <Path path={sheen} color="white" opacity={0.2} />
            </Group>
            <Path path={eyes} color={EYE_COLOR} />
          </Group>
        </Canvas>
      </Animated.View>
    </View>
  );
}
