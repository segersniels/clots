import { afterEach, expect, test } from "bun:test";

import { relayPush } from "./index.ts";

const env = {
  EXPO_ACCESS_TOKEN: "secret",
  SENDER_LIMIT: { limit: async () => ({ success: true }) },
};
const realFetch = globalThis.fetch;

/** Replaces Expo with answers in order, and keeps the token of each request that the worker sends. */
const stubExpo = (...answers: ReadonlyArray<Response>) => {
  const tokens: Array<string | null> = [];
  let next = 0;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    tokens.push(new Headers(init?.headers).get("Authorization"));

    return answers[next++]!;
  }) as typeof fetch;

  return tokens;
};

const refusalFor = (experienceId: string) =>
  Response.json(
    { errors: [{ code: "UNAUTHORIZED", metadata: { experienceId } }] },
    { status: 403 },
  );

const push = () =>
  new Request("https://relay.example", { method: "POST", body: JSON.stringify([{ to: "t" }]) });

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a push for the Clots app goes to Expo again with the token", async () => {
  const tokens = stubExpo(refusalFor("@segersniels/clots"), Response.json({ data: [] }));

  const answer = await relayPush(push(), env);

  expect(answer.status).toBe(200);
  expect(tokens).toEqual([null, "Bearer secret"]);
});

test("a push for another app of the account never gets the token", async () => {
  const tokens = stubExpo(refusalFor("@segersniels/mejl"));

  const answer = await relayPush(push(), env);

  expect(answer.status).toBe(403);
  expect(tokens).toEqual([null]);
});

test("an answer that Expo gives without the token goes back as it is", async () => {
  const tokens = stubExpo(
    Response.json({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }] }),
  );

  const answer = await relayPush(push(), env);

  expect(await answer.json()).toEqual({
    data: [{ status: "error", details: { error: "DeviceNotRegistered" } }],
  });
  expect(tokens).toEqual([null]);
});

test("a request that is not a POST reaches Expo not at all", async () => {
  const tokens = stubExpo();

  const answer = await relayPush(new Request("https://relay.example"), env);

  expect(answer.status).toBe(405);
  expect(tokens).toEqual([]);
});

test("a sender over its limit reaches Expo not at all", async () => {
  const tokens = stubExpo();
  const overLimit = { ...env, SENDER_LIMIT: { limit: async () => ({ success: false }) } };

  const answer = await relayPush(push(), overLimit);

  expect(answer.status).toBe(429);
  expect(tokens).toEqual([]);
});
