import { useNativeVariable } from "react-native-css";

/** Reads a color token of `global.css`, for a prop that takes a color and no class name. */
export const useCssVariable: (name: string) => string =
  process.env.EXPO_OS === "web" ? (name) => `var(${name})` : useNativeVariable;
