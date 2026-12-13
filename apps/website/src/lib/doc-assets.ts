import type { StaticImageData } from "next/image";

import introLight from "../../../../docs/assets/intro-light.png";
import routinesDark from "../../../../docs/assets/routines-dark.png";
import routinesLight from "../../../../docs/assets/routines-light.png";
import setupChooseDark from "../../../../docs/assets/setup-choose-dark.png";
import setupChooseLight from "../../../../docs/assets/setup-choose-light.png";
import setupLocalDark from "../../../../docs/assets/setup-local-dark.png";
import setupLocalLight from "../../../../docs/assets/setup-local-light.png";
import setupRemoteDark from "../../../../docs/assets/setup-remote-dark.png";
import setupRemoteLight from "../../../../docs/assets/setup-remote-light.png";

/** Maps every relative path under `docs/assets/` to its statically bundled Next.js image data. */
export const DOC_ASSETS: Record<string, StaticImageData> = {
  "intro-light.png": introLight,
  "routines-dark.png": routinesDark,
  "routines-light.png": routinesLight,
  "setup-choose-dark.png": setupChooseDark,
  "setup-choose-light.png": setupChooseLight,
  "setup-local-dark.png": setupLocalDark,
  "setup-local-light.png": setupLocalLight,
  "setup-remote-dark.png": setupRemoteDark,
  "setup-remote-light.png": setupRemoteLight,
};

/** Resolves a relative docs asset reference such as `./assets/routines-light.png` to static image metadata. */
export function resolveDocAsset(src: string): StaticImageData | undefined {
  const filename = src.replace(/^\.\/assets\//, "").replace(/^assets\//, "");

  return DOC_ASSETS[filename];
}
