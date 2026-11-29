import { Stack, useRouter } from "expo-router";

/**
 * Shows the actions at the end of the header of the bot list: search, and a new bot or project.
 * They are native bar items, so each one gets the round glass of the system.
 */
export function HeaderActions() {
  const router = useRouter();

  return (
    <Stack.Toolbar placement="right">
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
