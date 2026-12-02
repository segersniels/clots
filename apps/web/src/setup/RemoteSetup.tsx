import { SELF_HOSTING_GUIDE } from "@clots/client-runtime";
import { ArrowUpRightIcon } from "lucide-react";

import { ConnectServerForm, hostOf } from "@/components/ConnectServerForm.tsx";

import { desktop } from "./bridge.ts";
import { Screen, ScreenDescription, ScreenTitle } from "./Screen.tsx";

/** Adds a clots server of another machine to the app, next to the server on this machine. */
export function RemoteSetup({ onBack }: { onBack: () => void }) {
  const connect = async (address: string) => {
    const result = await desktop.connect(address);
    if (result.ok) {
      return null;
    }

    return {
      title: `Could not reach ${hostOf(address)}`,
      detail: "Check that the clots server runs, and that this machine is signed in to Tailscale.",
      code: result.code,
    };
  };

  return (
    <Screen onBack={onBack}>
      <ScreenTitle>Connect a server</ScreenTitle>
      <ScreenDescription>
        Enter the address of a clots server on your tailnet. Its bots show next to the bots on this
        machine.
      </ScreenDescription>
      <ConnectServerForm onConnect={connect} />

      <section className="mt-10 text-sm">
        <h2 className="font-medium">No server yet?</h2>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>On the machine that will run your bots, follow the self-hosting guide.</li>
          <li>
            Run <code className="rounded bg-muted/60 px-1 font-mono">clots up</code>. It prints a
            Tailscale login link and then the server address.
          </li>
          <li>Enter that address above.</li>
        </ol>
        <a
          href={SELF_HOSTING_GUIDE}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 font-medium underline underline-offset-4"
        >
          Read the self-hosting guide
          <ArrowUpRightIcon className="size-3.5" />
        </a>
      </section>
    </Screen>
  );
}
