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
import {
  Blur,
  Canvas,
  ColorMatrix,
  drawAsImage,
  Group,
  Paint,
  Path,
  Skia,
} from "@shopify/react-native-skia";
import { File, Paths } from "expo-file-system";
import { useEffectEvent, useState, type ComponentProps } from "react";
import { PixelRatio, View } from "react-native";
import Animated, { useDerivedValue, useSharedValue } from "react-native-reanimated";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";

const EYE_COLOR = "#141416";

/** The squash of an idle breath, as the web character has it. */
const IDLE_BREATH = {
  from: { transform: [{ scaleX: 1.012 }, { scaleY: 0.978 }] },
  to: { transform: [{ scaleX: 0.988 }, { scaleY: 1.022 }] },
};

/** The length of half an idle breath, in or out. */
const IDLE_BREATH_MS = 1700;

/** The width and the height of the picture of a still character, in pixels. A chip draws it at the size of its text. */
const PICTURE_PIXELS = 64;

/** How far the canvas reaches past the box on each side, as a part of the size. A hop and the goo blur need the room. */
const OVERFLOW = 0.25;

/** Places the art of a pose in a box of a size. The squash and the hop pivot on the bottom of the art, so the character stands on the ground. */
function artTransform({ fit, scaleX, scaleY, lift }: Pose, size: number, pad: number) {
  "worklet";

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
}

/** Builds the lobes of a pose as one path. */
function bodyPath({ circles }: Pose) {
  "worklet";

  const builder = Skia.PathBuilder.Make();
  for (const [cx, cy, r] of circles) {
    if (r > 0) {
      builder.addCircle(cx, cy, r);
    }
  }

  return builder.detach();
}

/** Builds the sheen of a pose. */
function sheenPath({ sheen: { x, y, rx, ry } }: Pose) {
  "worklet";

  return Skia.PathBuilder.Make()
    .addOval({ x: x - rx, y: y - ry, width: rx * 2, height: ry * 2 })
    .detach();
}

/** Turns the sheen of a pose around its center. */
function sheenTurn({ sheen: { x, y } }: Pose) {
  "worklet";

  return [
    { translateX: x },
    { translateY: y },
    { rotate: (-35 * Math.PI) / 180 },
    { translateX: -x },
    { translateY: -y },
  ];
}

/** Builds the two eyes of a pose. */
function eyesPath({ eyes: { x, y, gap, rx, ry } }: Pose) {
  "worklet";

  const builder = Skia.PathBuilder.Make();
  for (const side of [-1, 1]) {
    const cx = x + side * gap * 0.5;
    builder.addOval({ x: cx - rx, y: y - ry, width: rx * 2, height: ry * 2 });
  }

  return builder.detach();
}

/** Builds the filter that keeps the colors and turns the soft alpha of the blur into a hard edge, so the lobes melt like liquid. */
function gooMatrixOf(pixels: number) {
  const sharpness = gooSharpness(pixels);

  return [1, 0, 0, 0, 0].concat(
    [0, 1, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, sharpness, -sharpness * GOO_CUTOFF],
  );
}

type ArtProps = ComponentProps<typeof Group> & ComponentProps<typeof Path>;

/** Draws the body, the sheen and the eyes of one pose. The pose is a still one, or one that moves. */
function CharacterArt({
  transform,
  body,
  sheen,
  sheenTransform,
  eyes,
  color,
  gooMatrix,
  backing,
}: {
  transform: NonNullable<ArtProps["transform"]>;
  body: ArtProps["path"];
  sheen: ArtProps["path"];
  sheenTransform: NonNullable<ArtProps["transform"]>;
  eyes: ArtProps["path"];
  color: CharacterColor;
  gooMatrix: number[];
  /** Draws the character at half strength over a solid body of this color, so it stays solid. */
  backing?: string | undefined;
}) {
  const goo = (
    <Paint>
      <Blur blur={5} />
      <ColorMatrix matrix={gooMatrix} />
    </Paint>
  );

  return (
    <Group transform={transform}>
      {/* The backing is always drawn, because Skia does not draw a group that mounts before another one later. */}
      <Group layer={goo}>
        <Path path={body} color={backing ?? "transparent"} />
      </Group>
      <Group layer={backing === undefined ? undefined : <Paint opacity={0.5} />}>
        <Group layer={goo}>
          <Path path={body} color={COLOR_HEX[color]} />
        </Group>
        <Group transform={sheenTransform}>
          <Path path={sheen} color="white" opacity={0.2} />
        </Group>
        <Path path={eyes} color={EYE_COLOR} />
      </Group>
    </Group>
  );
}

/**
 * Draws a still character as a picture file, for a place that takes only a picture and no view,
 * such as a chip in a text. Gives the address of the file.
 */
export async function drawCharacterPicture(shape: CharacterShape, color: CharacterColor) {
  const still: MotionProps = { shape, mood: "idle", gaze: undefined, fitted: true, hops: 0 };
  const pose = new CharacterPose(() => still).frame(performance.now(), true)!;
  const picture = await drawAsImage(
    <CharacterArt
      transform={artTransform(pose, PICTURE_PIXELS, 0)}
      body={bodyPath(pose)}
      sheen={sheenPath(pose)}
      sheenTransform={sheenTurn(pose)}
      eyes={eyesPath(pose)}
      color={color}
      gooMatrix={gooMatrixOf(PICTURE_PIXELS)}
    />,
    { width: PICTURE_PIXELS, height: PICTURE_PIXELS },
  );
  const file = new File(Paths.cache, `character-${shape}-${color}.png`);
  file.write(picture!.encodeToBytes());

  return file.uri;
}

/**
 * Starts the loop of the motion when it mounts. The loop stops while no character moves, so the
 * character mounts it again for each change that the motion has to show.
 */
function WakeMotion() {
  useMountEffect(wake);

  return null;
}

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
  dimmed = false,
}: {
  shape: CharacterShape;
  color: CharacterColor;
  mood?: CharacterMood;
  size?: number;
  /** Makes the eyes look at a point. Without it, an idle character looks straight ahead. */
  gaze?: Gaze | undefined;
  /** Counts the hops that the character was asked for, such as one for each save. Each new count makes it hop once. */
  hops?: number;
  /**
   * Draws the character at half strength, as for a bot whose server is offline. Unlike a see-through
   * view, the character stays solid, so a line behind it, such as the connector to its clones, stays hidden.
   */
  dimmed?: boolean;
}) {
  const background = useCssVariable("--background");
  // React draws the first pose only. After that, the motion owns the pose, so a new shape can morph.
  const [firstPose] = useState(() => {
    const first: MotionProps = { shape, mood, gaze, fitted: true, hops };

    return new CharacterPose(() => first).frame(performance.now(), true)!;
  });
  const pose = useSharedValue<Pose>(firstPose);
  const [breathes, setBreathes] = useState(mood === "idle");

  // The motion reads the props of the last render on each frame.
  const latestProps = useEffectEvent((): MotionProps => ({
    shape,
    mood,
    gaze,
    fitted: true,
    hops,
  }));

  useMountEffect(() => {
    const motion = new CharacterPose(() => latestProps());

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
  });

  const pad = size * OVERFLOW;
  const canvasSize = size + pad * 2;
  const gooMatrix = gooMatrixOf(size * PixelRatio.get());

  const transform = useDerivedValue(() => artTransform(pose.get(), size, pad));
  const body = useDerivedValue(() => bodyPath(pose.get()));
  const sheen = useDerivedValue(() => sheenPath(pose.get()));
  const sheenTransform = useDerivedValue(() => sheenTurn(pose.get()));
  const eyes = useDerivedValue(() => eyesPath(pose.get()));

  return (
    <View style={{ width: size, height: size }}>
      <WakeMotion key={`${mood}:${shape}:${hops}:${gaze?.x}:${gaze?.y}`} />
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
          <CharacterArt
            transform={transform}
            body={body}
            sheen={sheen}
            sheenTransform={sheenTransform}
            eyes={eyes}
            color={color}
            gooMatrix={gooMatrix}
            backing={dimmed ? background : undefined}
          />
        </Canvas>
      </Animated.View>
    </View>
  );
}
