import { Platform } from "react-native";

/** The version of iOS, or none on Android, which draws its own icon for each symbol name. */
const IOS_VERSION =
  process.env.EXPO_OS === "ios" ? Number.parseFloat(String(Platform.Version)) : null;

/**
 * Names the icon of a move into a project: a folder with an arrow into it. iOS has that symbol
 * from iOS 18.1 on and draws no icon for it before, so an older iOS shows the plain folder.
 */
export const MOVE_TO_SYMBOL =
  IOS_VERSION === null || IOS_VERSION >= 18.1
    ? ("arrow.forward.folder" as const)
    : ("folder" as const);
