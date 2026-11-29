import { Link, Stack } from "expo-router";
import { Search } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";

import { CreateMenu, HEADER_HIT_SLOP } from "./create-menu";

/** Shows the actions at the end of the header of the bot list: search, and a new bot or project. */
export function HeaderActions() {
  const foreground = useCssVariable("--foreground");

  return (
    <Stack.Screen
      options={{
        headerRight: () => (
          <View className="flex-row items-center gap-5">
            <Link href="/search" asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search"
                hitSlop={HEADER_HIT_SLOP}
              >
                <Search size={22} color={foreground} />
              </Pressable>
            </Link>
            <CreateMenu />
          </View>
        ),
      }}
    />
  );
}
