import { Stack, useRouter } from "expo-router";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { inboxEnabled, inboxOpen, setInboxOpen } from "@/utils/inbox";

import { useInboxDot } from "./inbox";

/**
 * Shows the actions at the end of the header of the bot list: the inbox when the operator turned it
 * on, search, and a new bot or project. They are native bar items, so each one gets the round glass
 * of the system.
 */
export function HeaderActions() {
  const router = useRouter();
  const inboxShown = useStore(inboxEnabled);
  const inbox = useStore(inboxOpen);
  const attention = useCssVariable("--attention");
  // The inbox view already shows what needs the operator, so only the project view carries the dot.
  const dotShown = useInboxDot() && !inbox;

  return (
    <Stack.Toolbar placement="right">
      {inboxShown && (
        <Stack.Toolbar.Button
          icon={inbox ? "tray.fill" : "tray"}
          separateBackground
          accessibilityLabel="Inbox"
          onPress={() => setInboxOpen(!inbox)}
        >
          {dotShown && <Stack.Toolbar.Badge style={{ backgroundColor: attention }} />}
        </Stack.Toolbar.Button>
      )}
      {inboxShown && <Stack.Toolbar.Spacer width={8} />}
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
