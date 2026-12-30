import { Stack, useRouter } from "expo-router";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { inboxOpen, setInboxOpen } from "@/utils/inbox";

import { useInboxDot } from "./inbox";

/**
 * Shows the actions at the end of the header of the bot list: the inbox, search, and a new bot or
 * project. They are native bar items, so each one gets the round glass of the system.
 */
export function HeaderActions() {
  const router = useRouter();
  const inbox = useStore(inboxOpen);
  const dotShown = useInboxDot();
  const sentColor = useCssVariable("--bubble-sent");

  // The inbox view already shows what needs the operator, so only the project view carries the dot.
  let inboxIcon: "tray.fill" | "tray.badge" | "tray" = "tray";
  if (inbox) {
    inboxIcon = "tray.fill";
  } else if (dotShown) {
    // A native badge on a glass bar button is a large circle, so the small dot comes with the symbol.
    inboxIcon = "tray.badge";
  }

  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon={inboxIcon}
        separateBackground
        accessibilityLabel="Inbox"
        // The prominent style fills the glass with the tint, which shows that the inbox view is open.
        {...(inbox && { variant: "prominent" as const, tintColor: sentColor })}
        onPress={() => setInboxOpen(!inbox)}
      />
      <Stack.Toolbar.Spacer width={8} />
      <Stack.Toolbar.Button
        icon="magnifyingglass"
        separateBackground
        accessibilityLabel="Search"
        onPress={() => router.push("/search")}
      />
      {/* Each item has its own round glass. Without that, the system puts both items in one capsule. */}
      <Stack.Toolbar.Spacer width={8} />
      <Stack.Toolbar.Menu icon="plus" separateBackground accessibilityLabel="New">
        <Stack.Toolbar.MenuAction icon="person.badge.plus" onPress={() => router.push("/new-bot")}>
          New bot
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction
          icon="folder.badge.plus"
          onPress={() => router.push("/new-project")}
        >
          New project
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
