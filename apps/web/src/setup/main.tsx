import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { followSystemColorScheme } from "../lib/color-scheme.ts";
import "../styles.css";
import { desktop } from "./bridge.ts";
import { ConnectScreen } from "./ConnectScreen.tsx";
import { LocalSetup } from "./LocalSetup.tsx";
import { RemoteSetup } from "./RemoteSetup.tsx";

type SetupScreen = "local" | "connect" | "remote";

const params = new URLSearchParams(location.search);

/**
 * The app opens the checklist with a `screen` when its server does not answer at start. Without one,
 * it is the first run, which offers to connect a server of another machine after the checklist.
 */
const firstRun = params.get("screen") === null;

/** A server of another machine that the page adds once the app's own server runs. */
const addServer = params.get("addServer") ?? undefined;

/** The desktop app's first-run flow: set up the server on this machine, then optionally connect another. */
function SetupApp() {
  const [screen, setScreen] = useState<SetupScreen>("local");

  if (screen === "remote") {
    return <RemoteSetup onBack={() => setScreen("connect")} />;
  }

  if (screen === "connect") {
    return (
      <ConnectScreen
        onConnect={() => setScreen("remote")}
        onSkip={() => void desktop.openLocal()}
      />
    );
  }

  return (
    <LocalSetup
      firstRun={firstRun}
      onReady={() => (firstRun ? setScreen("connect") : void desktop.openLocal(addServer))}
    />
  );
}

followSystemColorScheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SetupApp />
  </StrictMode>,
);
