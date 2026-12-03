import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { followSystemColorScheme } from "../lib/color-scheme.ts";
import "../styles.css";
import { desktop } from "./bridge.ts";
import { ChooseScreen, ConnectScreen } from "./ConnectScreen.tsx";
import { LocalSetup } from "./LocalSetup.tsx";
import { RemoteSetup } from "./RemoteSetup.tsx";

/** `add` connects a server next to this machine's server, and `remote` connects the app's only server. */
type SetupScreen = "choose" | "local" | "connect" | "add" | "remote";

const params = new URLSearchParams(location.search);

/**
 * The app opens the checklist with `screen=local` when its own server does not answer at start, or
 * to set one up later. It opens `screen=remote` when the server of another machine does not answer.
 */
const startScreen = params.get("screen");

/** Without the checklist at start, it is part of the first run, which offers to connect a server afterwards. */
const firstRun = startScreen !== "local";

/** Servers of other machines that the page adds once the app's own server runs. */
const addServers = params.getAll("addServer");

/** Picks the first screen: the screen that the app asks for, or the choice on the first run. */
const firstScreen = (): SetupScreen => {
  if (startScreen === "local" || startScreen === "remote") {
    return startScreen;
  }

  return "choose";
};

/** The desktop app's first-run flow: choose where the bots run, then set up that server. */
function SetupApp() {
  const [screen, setScreen] = useState<SetupScreen>(firstScreen);
  const choose = () => setScreen("choose");

  if (screen === "remote") {
    return <RemoteSetup mode="remote" onBack={choose} />;
  }

  if (screen === "add") {
    return <RemoteSetup mode="local" onBack={() => setScreen("connect")} />;
  }

  if (screen === "connect") {
    return (
      <ConnectScreen onConnect={() => setScreen("add")} onSkip={() => void desktop.openLocal()} />
    );
  }

  if (screen === "local" && firstRun) {
    return <LocalSetup firstRun onReady={() => setScreen("connect")} onBack={choose} />;
  }

  if (screen === "local") {
    return (
      <LocalSetup
        firstRun={false}
        onReady={() => void desktop.openLocal(addServers)}
        // A later setup from the server of another machine can go back to it. The app's own server has nowhere else to go.
        {...(addServers.length > 0 ? { onBack: () => void desktop.openStart() } : {})}
      />
    );
  }

  return <ChooseScreen onChoose={setScreen} />;
}

followSystemColorScheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SetupApp />
  </StrictMode>,
);
