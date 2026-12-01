import { useState } from "react";
import { AccessibilityInfo } from "react-native";

import { useMountEffect } from "@/hooks/use-mount-effect";

/** Tells whether the operator asked the system for less transparency. A glass surface then shows a solid fill. */
export function useReduceTransparency() {
  const [reduced, setReduced] = useState(false);

  useMountEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => setReduced(enabled));
    const changes = AccessibilityInfo.addEventListener("reduceTransparencyChanged", (enabled) =>
      setReduced(enabled),
    );

    return () => changes.remove();
  });

  return reduced;
}
