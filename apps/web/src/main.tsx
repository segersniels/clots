import { makeVisibilityResubscriber } from "@clots/client-runtime";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { client } from "./client.ts";
import { startDiagnostics } from "./diagnostics.ts";
import { followSystemColorScheme } from "./lib/color-scheme.ts";
import { startBotNotifications } from "./notifications.ts";
import { routeTree } from "./routeTree.gen.ts";
import "./styles.css";
import { keepWorkingThreadsCurrent } from "./thread-keep-alive.ts";

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// The desktop app marks itself in the user agent. The styles then make room for its window frame.
const desktop = /clots-desktop\/(\w+)/.exec(navigator.userAgent);
if (desktop !== null) {
  document.documentElement.classList.add("desktop", `desktop-${desktop[1]}`);
}

followSystemColorScheme();
startBotNotifications(
  (botId) => router.matchRoute({ to: "/bots/$botId", params: { botId } }) !== false,
  (botId) => void router.navigate({ to: "/bots/$botId", params: { botId } }),
);
keepWorkingThreadsCurrent();
startDiagnostics();

// A stream can stop without an error during a long sleep, while brief tab switches on a live socket keep existing streams running.
const visibility = makeVisibilityResubscriber({
  onVisible: (hiddenMs) => {
    client.ensureConnected(hiddenMs);
    client.wake();
  },
});

if (document.visibilityState === "hidden") {
  visibility.onHidden();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    visibility.onHidden();
  } else if (document.visibilityState === "visible") {
    visibility.onVisible();
  }
});

// An added server that was away waits minutes between tries, so the operator who comes back gets a try at once.
window.addEventListener("focus", () => client.wake());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
