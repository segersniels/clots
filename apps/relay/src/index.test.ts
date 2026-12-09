import { afterEach, expect, test } from "bun:test";

import {
  clearVerifiedTokens,
  MAX_VERIFIED_TOKENS,
  relayPush,
  VERIFIED_TOKEN_TTL_MS,
} from "./index.ts";

const env = {
  EXPO_ACCESS_TOKEN: "secret",
  SENDER_LIMIT: { limit: async () => ({ success: true }) },
};
const realFetch = globalThis.fetch;
const realDateNow = Date.now;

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

const push = (to: string | ReadonlyArray<string> = "t") =>
  new Request("https://relay.example", { method: "POST", body: JSON.stringify([{ to }]) });

afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realDateNow;
  clearVerifiedTokens();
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

test("subsequent pushes for a verified Clots token skip the unauthenticated check", async () => {
  const tokens = stubExpo(
    refusalFor("@segersniels/clots"),
    Response.json({ data: [{ status: "ok" }] }),
    Response.json({ data: [{ status: "ok" }] }),
  );

  const first = await relayPush(push("token-a"), env);
  const second = await relayPush(push("token-a"), env);

  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  expect(tokens).toEqual([null, "Bearer secret", "Bearer secret"]);
});

test("an unverified token in a batch still triggers verification before adding the token", async () => {
  const tokens = stubExpo(
    refusalFor("@segersniels/clots"),
    Response.json({ data: [{ status: "ok" }] }),
    refusalFor("@segersniels/mejl"),
  );

  await relayPush(push("token-a"), env);
  const mixed = await relayPush(push(["token-a", "token-other-app"]), env);

  expect(mixed.status).toBe(403);
  expect(tokens).toEqual([null, "Bearer secret", null]);
});

test("a push with multiple Clots tokens in `to` caches every token in the array", async () => {
  const tokens = stubExpo(
    refusalFor("@segersniels/clots"),
    Response.json({ data: [{ status: "ok" }, { status: "ok" }] }),
    Response.json({ data: [{ status: "ok" }] }),
    Response.json({ data: [{ status: "ok" }] }),
  );

  const first = await relayPush(push(["token-1", "token-2"]), env);
  const second = await relayPush(push("token-1"), env);
  const third = await relayPush(push("token-2"), env);

  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  expect(third.status).toBe(200);
  expect(tokens).toEqual([null, "Bearer secret", "Bearer secret", "Bearer secret"]);
});

test("a verified token is re-verified after its TTL expires", async () => {
  let now = 1_000_000;
  Date.now = () => now;

  const tokens = stubExpo(
    refusalFor("@segersniels/clots"),
    Response.json({ data: [{ status: "ok" }] }),
    refusalFor("@segersniels/clots"),
    Response.json({ data: [{ status: "ok" }] }),
  );

  await relayPush(push("token-ttl"), env);
  now += VERIFIED_TOKEN_TTL_MS;
  await relayPush(push("token-ttl"), env);

  expect(tokens).toEqual([null, "Bearer secret", null, "Bearer secret"]);
});

test("the verified token cache evicts the oldest entries once it reaches its size bound", async () => {
  const answers: Array<Response> = [];
  for (let i = 0; i <= MAX_VERIFIED_TOKENS; i++) {
    answers.push(refusalFor("@segersniels/clots"), Response.json({ data: [{ status: "ok" }] }));
  }
  // Re-verifying the evicted oldest token requires two calls again.

  answers.push(refusalFor("@segersniels/clots"), Response.json({ data: [{ status: "ok" }] }));
  const tokens = stubExpo(...answers);

  for (let i = 0; i <= MAX_VERIFIED_TOKENS; i++) {
    await relayPush(push(`token-${i}`), env);
  }

  const callsBeforeRecheck = tokens.length;
  await relayPush(push("token-0"), env);

  expect(tokens.slice(callsBeforeRecheck)).toEqual([null, "Bearer secret"]);
});
