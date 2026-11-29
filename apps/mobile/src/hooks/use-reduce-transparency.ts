import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Tells whether the operator asked the system for less transparency. A glass surface then shows a solid fill. */
export function useReduceTransparency() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduced);
    const changes = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduced);

    return () => changes.remove();
  }, []);

  return reduced;
}
