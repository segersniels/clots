import { Image } from "react-native";

/** The picture of a skill in a chip. The chip gives it the color of its text. */
export const SKILL_PICTURE = Image.resolveAssetSource(
  require("../../assets/chip-icons/skill.png"),
)!.uri;
