import { useRouter } from "expo-router";
import { Plus } from "lucide-react-native";
import { View } from "react-native";

import { NativeMenu } from "@/components/ui/native-menu";
import { useCssVariable } from "@/hooks/use-css-variable";

/** How far the touch area of a header control reaches past its picture, so it is 44 points at least. */
export const HEADER_HIT_SLOP = 11;

/**
 * Asks what the operator wants to make in a menu on the button, as the create dialog of the web
 * client does. The flow of each choice is a screen.
 */
export function CreateMenu() {
  const router = useRouter();
  const foreground = useCssVariable("--foreground");

  return (
    <NativeMenu
      actions={[
        { id: "/new-bot", title: "New bot", image: "person.badge.plus" },
        { id: "/new-project", title: "New project", image: "folder.badge.plus" },
      ]}
      onPressAction={(event) => router.push(event.nativeEvent.event as "/new-bot" | "/new-project")}
    >
      <View accessibilityRole="button" accessibilityLabel="New" hitSlop={HEADER_HIT_SLOP}>
        <Plus size={24} color={foreground} />
      </View>
    </NativeMenu>
  );
}
