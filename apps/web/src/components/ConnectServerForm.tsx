import { GlobeIcon, RotateCwIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";

/** Why a server did not connect: what happened, what to check, and the code of the error. */
export interface ConnectFailure {
  readonly title: string;
  readonly detail?: string;
  readonly code?: string;
}

type Connection =
  | { readonly name: "idle" }
  | { readonly name: "connecting" }
  | { readonly name: "failed"; readonly failure: ConnectFailure };

/** Reduces an address such as `https://clots.example.ts.net/` to its host for an error message. */
export const hostOf = (address: string) => address.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

/**
 * Asks for the address of a clots server on the tailnet and connects it, for the setup screen and for
 * Preferences. Each of them writes its own description above it. `onConnect` resolves with null once the server is connected, or with the failure.
 * `children` shows under the field, such as a choice for the new server.
 */
export function ConnectServerForm({
  initialAddress = "",
  onConnect,
  children,
}: {
  initialAddress?: string;
  onConnect: (address: string) => Promise<ConnectFailure | null>;
  children?: ReactNode;
}) {
  const fieldId = useId();
  const [address, setAddress] = useState(initialAddress);
  const [connection, setConnection] = useState<Connection>({ name: "idle" });

  const connect = async () => {
    setConnection({ name: "connecting" });
    const failure = await onConnect(address);

    // A connected server leaves this form, so the button keeps its spinner until then.
    if (failure !== null) {
      setConnection({ name: "failed", failure });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void connect();
  };

  const connecting = connection.name === "connecting";

  return (
    <>
      <form onSubmit={submit} className="mt-7">
        <Field>
          <FieldLabel htmlFor={fieldId}>Server address</FieldLabel>
          <div className="flex gap-2">
            <InputGroup className="h-10 rounded-xl border-transparent bg-muted/60 has-[[aria-invalid=true]]:border-destructive dark:bg-muted/60">
              <InputGroupAddon>
                <GlobeIcon />
                <InputGroupText>https://</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id={fieldId}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="clots.your-tailnet.ts.net"
                disabled={connecting}
                aria-invalid={connection.name === "failed"}
                autoFocus
                spellCheck={false}
              />
            </InputGroup>
            <Button
              type="submit"
              className="h-10 rounded-xl px-4"
              disabled={connecting || address.trim() === ""}
            >
              {connecting && <Spinner />}
              Connect
            </Button>
          </div>
          <FieldDescription>
            Find it in Preferences on the computer that runs clots.
          </FieldDescription>
        </Field>
        {children}
      </form>

      {connection.name === "failed" && (
        <div className="mt-5 flex gap-3 animate-in fade-in duration-150 motion-reduce:animate-none">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive text-white">
            <XIcon className="size-3.5" strokeWidth={3} />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-destructive">{connection.failure.title}</p>
            {connection.failure.detail !== undefined && (
              <p className="mt-1 text-sm text-muted-foreground">{connection.failure.detail}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void connect()}>
                <RotateCwIcon />
                Try again
              </Button>
              {connection.failure.code !== undefined && (
                <code className="rounded-md bg-muted/60 px-2 py-1 font-mono text-xs select-text">
                  {connection.failure.code}
                </code>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
