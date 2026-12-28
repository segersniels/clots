import type { BotId, CredentialField, CredentialRequest } from "@clots/contracts";
import { CREDENTIAL_LABELS } from "@clots/client-runtime";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { client } from "../client.ts";

/** The attributes of the input of each field, for the right keyboard on a touch screen. */
const INPUT_PROPS = {
  username: { type: "text", autoCapitalize: "none", spellCheck: false },
  password: { type: "password" },
  // Some codes have letters, so this field keeps the full keyboard.
  code: { type: "text", autoCapitalize: "none", spellCheck: false },
} as const;

/**
 * Asks the operator to type a login that the server fills into the bot's browser. The inputs keep
 * the values themselves, so no state or store of the app ever holds them.
 */
export function CredentialCard({
  botId,
  botName,
  request,
  onOpenScreen,
}: {
  botId: BotId;
  botName: string;
  request: CredentialRequest;
  /** Opens the bot's screen in the take-over window, so the operator can look at the page or log in there. */
  onOpenScreen: () => void;
}) {
  const [screenOpened, setScreenOpened] = useState(false);

  const fillIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const typed = new FormData(form);
    const values: { [Name in CredentialField]?: string } = {};
    for (const field of request.fields) {
      values[field] = String(typed.get(field));
    }

    form.reset();
    void client.resolveCredentialRequest(botId, request.id, values);
  };

  if (request.state === "done") {
    return (
      <p className="flex items-center gap-2">
        <CheckIcon className="size-4 text-attention" />
        Filled in on {request.host}.
      </p>
    );
  }

  if (request.state === "failed") {
    return (
      <p className="flex items-center gap-2 text-destructive">
        <CircleAlertIcon className="size-4 shrink-0" />
        {request.error}
      </p>
    );
  }

  const filling = request.state === "filling";

  return (
    <form onSubmit={fillIn} autoComplete="off" className="w-72 max-w-full">
      <p className="font-medium wrap-anywhere">Log in on {request.host}</p>
      {request.pageHost !== undefined && (
        <p className="mt-1 text-[12.5px] text-muted-foreground wrap-anywhere">
          The form is part of a page on {request.pageHost}.
        </p>
      )}
      <div className="mt-3 flex flex-col gap-3">
        {request.fields.map((field, index) => (
          <Field key={field} className="gap-1.5">
            <FieldLabel htmlFor={`${request.id}-${field}`} className="text-[13px]">
              {CREDENTIAL_LABELS[field]}
            </FieldLabel>
            <Input
              id={`${request.id}-${field}`}
              name={field}
              required
              autoFocus={index === 0}
              autoComplete={field === "code" ? "one-time-code" : "off"}
              disabled={filling}
              className="bg-background"
              {...INPUT_PROPS[field]}
            />
          </Field>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] leading-normal text-muted-foreground">
        clots fills it into {botName}'s browser. It does not show it to {botName} and does not save
        it.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" disabled={filling}>
          {filling && <Spinner className="motion-reduce:animate-none" />}
          {filling ? "Logging in…" : "Log in"}
        </Button>
        <Button
          variant="outline"
          disabled={filling}
          onClick={() => {
            setScreenOpened(true);
            onOpenScreen();
          }}
        >
          Open screen
        </Button>
        <Button
          variant="outline"
          disabled={filling}
          onClick={() => void client.resolveCredentialRequest(botId, request.id, null)}
        >
          Decline
        </Button>
      </div>
      {screenOpened && (
        <p className="mt-3 text-[12.5px] text-muted-foreground transition-opacity duration-200 ease-out starting:opacity-0">
          Logged in on the screen yourself?{" "}
          <Button
            variant="link"
            disabled={filling}
            className="h-auto p-0 text-[12.5px]"
            // The request brings a takeover with the same id, which this ends.
            onClick={() => void client.resolveHandoff(botId, request.id)}
          >
            I am done
          </Button>
        </p>
      )}
    </form>
  );
}
