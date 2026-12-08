import { Link, Stack } from "expo-router";
import { Inbox, Search } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { inboxEnabled, inboxOpen, setInboxOpen } from "@/utils/inbox";

import { CreateMenu, HEADER_HIT_SLOP } from "./create-menu";
import { useInboxDot } from "./inbox";

/** Shows the actions at the end of the header of the bot list: the inbox when the operator turned it on, search, and a new bot or project. */
export function HeaderActions() {
  const foreground = useCssVariable("--foreground");
  const background = useCssVariable("--background");
  const inboxShown = useStore(inboxEnabled);
  const inbox = useStore(inboxOpen);
  // The inbox view already shows what needs the operator, so only the project view carries the dot.
  const dotShown = useInboxDot() && !inbox;

  return (
    <Stack.Screen
      options={{
        headerRight: () => (
          <View className="flex-row items-center gap-5">
            {inboxShown && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Inbox"
                accessibilityState={{ selected: inbox }}
                onPress={() => setInboxOpen(!inbox)}
                hitSlop={HEADER_HIT_SLOP}
                // The circle shows that the inbox view is open. Its box stays the same, so the icons do not move, and the margin keeps the gap to Search.
                className={`size-9 items-center justify-center rounded-full ${inbox ? "bg-secondary" : ""}`}
                style={{ marginHorizontal: -7 }}
              >
                <Inbox size={22} color={foreground} />
                {dotShown && (
                  <View
                    className="absolute top-[5px] right-[5px] size-2 rounded-full bg-attention"
                    style={{ boxShadow: `0 0 0 2px ${background}` }}
                  />
                )}
              </Pressable>
            )}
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
