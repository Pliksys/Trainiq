import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** «Reducir movimiento» de iOS. */
export function useReduceMotion() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => sub.remove();
  }, []);
  return on;
}
