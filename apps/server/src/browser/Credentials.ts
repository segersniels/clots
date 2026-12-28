import type { CredentialField } from "@clots/contracts";
import { renameSync, rmSync, writeFileSync } from "node:fs";

import type { BotChrome } from "./BotChrome.ts";
import { browserHoldFile, readPages } from "./BotChrome.ts";
import { connect } from "./Logins.ts";

/** What the operator typed for each field. It lives in memory only, and no error or result may hold it. */
export type TypedValues = { readonly [Field in CredentialField]?: string };

/** The CSS selector of the input of each field, which the bot points to. */
export type CredentialInputs = { readonly [Field in CredentialField]?: string };

/** The document that shows the login form: a page of the bot's browser, or a frame inside one. */
export interface CredentialForm {
  readonly targetId: string;
  readonly frameId: string;
  /** The host of the document that gets the login, with its port, as the browser reports it. */
  readonly host: string;
  /** The host of the page around a frame, when it differs. */
  readonly pageHost: string | undefined;
}

/** The longest time that the bot's browser commands wait for a fill. A server that stops during one leaves the hold behind. */
const HOLD_MS = 45_000;

/** How long a running browser command gets to finish before agent-browser detaches. */
const COMMANDS_FINISH_MS = 300;

/** How often the server looks whether the value has left the page. */
const CHECK_MS = 200;

/** How long the page must send no request before its answer to the login counts as complete. */
const QUIET_MS = 1000;

/** The longest wait for that answer. Some pages always have a request open. */
const ANSWER_TIMEOUT_MS = 12_000;

/** The longest wait for one answer of the DevTools connection. */
const DEVTOOLS_TIMEOUT_MS = 5000;

/**
 * The functions that run in the page. They run in an isolated world, where the scripts of the page
 * cannot change them. The world belongs to one document, so a page that navigates away ends it, and
 * no value can reach the next page.
 */
const PAGE_FUNCTIONS = `
  const inputsIn = (root) =>
    [...root.querySelectorAll("*")].flatMap((element) => [
      ...(element instanceof HTMLInputElement ? [element] : []),
      ...(element.shadowRoot ? inputsIn(element.shadowRoot) : []),
    ]);
  const isOpen = (input) => input.checkVisibility() && !input.disabled && !input.readOnly;
  // The bot can point to the wrong input, so a password goes only into a real password field.
  const TYPES = {
    username: ["text", "email", "tel", "number"],
    password: ["password"],
    code: ["text", "tel", "number", "password"],
  };
  const find = (field, selector) =>
    inputsIn(document).find(
      (input) => input.matches(selector) && isOpen(input) && TYPES[field].includes(input.type),
    );
  const write = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  };
  // Some pages split a code over boxes of one character each.
  const boxes = () => inputsIn(document).filter((input) => input.maxLength === 1);
  const holding = (secrets) => {
    const split = boxes();
    const code = split.map((input) => input.value).join("");
    return [
      ...inputsIn(document).filter((input) =>
        secrets.some((secret) => input.value === secret || input.getAttribute("value") === secret),
      ),
      ...(code !== "" && secrets.includes(code) ? split : []),
    ];
  };
`;

/** One frame of a page. A frame of another site runs in its own process and has its own DevTools session. */
interface Frame {
  readonly sessionId: string;
  readonly frameId: string;
}

/** Opens the DevTools connection of one page with all its frames, and follows the requests that they send. */
const openPage = async (port: number, targetId: string) => {
  const browser = await connect(port);
  const send = (method: string, params: object = {}, sessionId?: string) =>
    Promise.race([
      browser.send(method, params, sessionId),
      Bun.sleep(DEVTOOLS_TIMEOUT_MS).then(() => {
        throw new Error("The page does not answer.");
      }),
    ]);
  /** The open requests of each session. */
  const sessions = new Map<string, Set<string>>();

  const follow = async (sessionId: string) => {
    sessions.set(sessionId, new Set());
    await send("Network.enable", {}, sessionId);
    await send(
      "Target.setAutoAttach",
      { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
      sessionId,
    );
  };

  browser.listeners.add(({ method, params, sessionId = "" }) => {
    if (method === "Target.attachedToTarget" && params.targetInfo.type === "iframe") {
      // A frame can close before the server follows it.
      void follow(params.sessionId).catch(() => sessions.delete(params.sessionId));
    } else if (method === "Target.detachedFromTarget") {
      sessions.delete(params.sessionId);
    } else if (method === "Network.requestWillBeSent") {
      sessions.get(sessionId)?.add(params.requestId);
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      sessions.get(sessionId)?.delete(params.requestId);
    }
  });

  /** Lists the frames that the page has now. The main frame comes first. */
  const frames = async (): Promise<ReadonlyArray<Frame>> => {
    const trees = await Promise.all(
      [...sessions.keys()].map(async (sessionId) => {
        const idsOf = (tree: any): ReadonlyArray<string> => [
          tree.frame.id,
          ...(tree.childFrames ?? []).flatMap(idsOf),
        ];
        const answer = await send("Page.getFrameTree", {}, sessionId).catch(() => undefined);

        return answer === undefined
          ? []
          : idsOf(answer.frameTree).map((frameId) => ({ sessionId, frameId }));
      }),
    );

    return trees.flat();
  };

  /** Runs a function body in the document of a frame. The arguments go beside the code, so a value is never part of a script. */
  const run = async (
    { sessionId, frameId }: Frame,
    body: string,
    ...args: ReadonlyArray<string>
  ) => {
    const { executionContextId } = await send(
      "Page.createIsolatedWorld",
      { frameId, worldName: "clots" },
      sessionId,
    );
    const { result, exceptionDetails } = await send(
      "Runtime.callFunctionOn",
      {
        functionDeclaration: `function (...args) { ${PAGE_FUNCTIONS} ${body} }`,
        executionContextId,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      },
      sessionId,
    );

    // The details could quote the page, so they stay here.
    if (exceptionDetails !== undefined) {
      throw new Error("The page stopped the script.");
    }

    return result.value;
  };

  try {
    const attached = await send("Target.attachToTarget", { targetId, flatten: true });
    await follow(attached.sessionId);

    return {
      frames,
      run,
      openRequests: () => [...sessions.values()].reduce((sum, open) => sum + open.size, 0),
      send: (method: string, params?: object) => send(method, params, attached.sessionId),
      close: browser.close,
    };
  } catch (error) {
    browser.close();

    throw error;
  }
};

type Page = Awaited<ReturnType<typeof openPage>>;

/**
 * Finds the document in the bot's browser that has all the inputs that the bot points to. Chrome
 * lists the page that was in front last first, which is the page that the bot works on.
 */
export const findCredentialForm = async (
  port: number,
  inputs: CredentialInputs,
): Promise<CredentialForm | undefined> => {
  for (const { targetId, url } of await readPages(port)) {
    const page = await openPage(port, targetId).catch(() => undefined);
    if (page === undefined) {
      continue;
    }

    try {
      for (const frame of await page.frames()) {
        const host = await page
          .run(
            frame,
            "return Object.entries(JSON.parse(args[0])).every(([field, selector]) => find(field, selector)) ? location.host : '';",
            JSON.stringify(inputs),
          )
          .catch(() => "");

        // A document without a host, such as about:blank, cannot tell the operator who gets the login.
        if (host !== "") {
          const pageHost = new URL(url).host;

          return {
            targetId,
            frameId: frame.frameId,
            host,
            pageHost: pageHost === host ? undefined : pageHost,
          };
        }
      }
    } finally {
      page.close();
    }
  }

  return undefined;
};

/** Presses Enter in the field that has the focus, as a person who logs in does. */
const pressEnter = async (page: Page) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...key });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
};

/** Runs a function body with the secrets in every frame of the page, and tells whether one of them returned `true`. */
const inEachFrame = async (page: Page, body: string, secrets: string) => {
  const results = await Promise.all(
    (await page.frames()).map((frame) =>
      // A document that changed under the script gives no answer, so the next check decides.
      page.run(frame, body, secrets).catch(() => true),
    ),
  );

  return results.length === 0 || results.includes(true);
};

/** Checks whether an input of the page still holds one of the secrets. */
const holdsSecret = (page: Page, secrets: string) =>
  inEachFrame(
    page,
    "return document.readyState === 'loading' || holding(JSON.parse(args[0])).length > 0;",
    secrets,
  );

/**
 * Waits until the page answered the login, and then removes the secret from every field that still
 * holds it, such as after a wrong password. Returns whether no field holds it anymore.
 */
const clearSecrets = async (page: Page, secrets: string) => {
  const deadline = Date.now() + ANSWER_TIMEOUT_MS;
  let quietSince = Date.now();

  while (Date.now() < deadline) {
    await Bun.sleep(CHECK_MS);
    if (page.openRequests() > 0) {
      quietSince = Date.now();

      continue;
    }

    if (Date.now() - quietSince < QUIET_MS) {
      continue;
    }

    if (!(await holdsSecret(page, secrets))) {
      return true;
    }

    // The events tell the page's own code, which would otherwise write the value back.
    await inEachFrame(
      page,
      "for (const input of holding(JSON.parse(args[0]))) { input.removeAttribute('value'); write(input, ''); }",
      secrets,
    );
    quietSince = Date.now();
  }

  // The page never became quiet, or it puts the value back. A new load of its address starts without it.
  if (!(await holdsSecret(page, secrets))) {
    return true;
  }

  const [main] = await page.frames();
  if (main !== undefined) {
    await page
      .run(main, "location.replace(location.pathname + location.search);")
      .catch(() => undefined);
  }

  await Bun.sleep(QUIET_MS * 2);

  return !(await holdsSecret(page, secrets));
};

/** The outcome of a fill, for the bot and the card. A `failed` one says why, in words that never hold a value. */
export type FillResult =
  { readonly state: "done" } | { readonly state: "failed"; readonly error: string };

const failed = (error: string): FillResult => ({ state: "failed", error });

/**
 * Fills the operator's values into the page and submits its form. The commands of the bot's browser
 * wait during the fill, and agent-browser detaches first, which ends its recordings and its log of
 * requests. The bot gets its browser back only when no field holds the password or the code.
 */
export const fillCredentials = async (
  chrome: BotChrome,
  { targetId, frameId, host }: CredentialForm,
  inputs: CredentialInputs,
  values: TypedValues,
  detach: () => Promise<unknown>,
): Promise<FillResult> => {
  const holdFile = browserHoldFile(chrome.profile);
  const secrets = JSON.stringify([values.password, values.code].filter((value) => value));
  let page: Page | undefined;

  // The rename gives a waiting command the whole file at once.
  writeFileSync(`${holdFile}.new`, String(Date.now() + HOLD_MS));
  renameSync(`${holdFile}.new`, holdFile);

  try {
    await Bun.sleep(COMMANDS_FINISH_MS);
    await detach();

    page = await openPage(chrome.port, targetId);
    await page.send("Page.bringToFront");
    const frame = (await page.frames()).find((each) => each.frameId === frameId);
    if (frame === undefined) {
      return failed("The login form is gone, so nothing was filled in.");
    }

    // The check of the host and the fill are one step in one document, so the page cannot change in between.
    const outcome = await page.run(
      frame,
      `
      const [host, inputs, values] = [args[0], JSON.parse(args[1]), JSON.parse(args[2])];
      if (location.host !== host) return "moved";
      const targets = Object.entries(inputs).map(([field, selector]) => [find(field, selector), values[field]]);
      if (targets.some(([input]) => !input)) return "missing";
      for (const [input, value] of targets) {
        input.focus();
        if (input.maxLength === 1) boxes().forEach((box, index) => write(box, value[index] ?? ""));
        else write(input, value);
      }
      return "filled";
      `,
      host,
      JSON.stringify(inputs),
      JSON.stringify(values),
    );

    if (outcome === "moved") {
      return failed(`The page is no longer on ${host}, so nothing was filled in.`);
    }

    if (outcome === "missing") {
      return failed("The page no longer shows these fields, so nothing was filled in.");
    }

    // The page's own code reads the new values before the form goes out.
    await Bun.sleep(CHECK_MS);
    await pressEnter(page);

    return (await clearSecrets(page, secrets))
      ? { state: "done" }
      : failed("The page keeps the login in a field.");
  } catch {
    // The reason could quote the page, so nobody gets it.
    if (page !== undefined) {
      await clearSecrets(page, secrets).catch(() => undefined);
    }

    return failed("The browser stopped the fill.");
  } finally {
    page?.close();

    // An open screen attaches agent-browser again during the fill, and its log of requests then holds the login.
    await detach().catch(() => undefined);
    rmSync(holdFile, { force: true });
  }
};
