/**
 * Passes the push notifications of every Clots server on to the Expo push service. Expo accepts a
 * push to the Clots app only with the access token of its Expo account, and a server that an
 * operator hosts must not have that token. This worker holds the token and adds it.
 */

/** The address of the Expo push service, which passes a notification on to Apple or Google. */
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** The name of the Clots app at Expo. The worker adds the token only for phones of this app. */
const CLOTS_APP = "@segersniels/clots";

/** The longest request that the worker reads, in characters. Expo takes at most 100 notifications of 4 KiB each. */
const MAX_BODY_LENGTH = 512 * 1024;

/** How long a token verified as belonging to the Clots app stays in the in-isolate cache. */
export const VERIFIED_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** Upper bound on cached tokens per worker isolate so memory stays small. */
export const MAX_VERIFIED_TOKENS = 1000;

/** Maps each verified Clots push token to the timestamp (ms) when its verification expires. */
const verifiedTokens = new Map<string, number>();

/** Clears the in-isolate verified token cache. */
export const clearVerifiedTokens = () => {
  verifiedTokens.clear();
};

/**
 * Extracts every push token from an Expo push request body. Returns `undefined` when the body is
 * not valid JSON or does not match Expo's message shape, so the caller falls back to verification.
 */
const extractPushTokens = (body: string): ReadonlyArray<string> | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }

  const messages = Array.isArray(parsed) ? parsed : [parsed];
  if (messages.length === 0) {
    return undefined;
  }

  const tokens: Array<string> = [];
  for (const message of messages) {
    if (typeof message !== "object" || message === null || !("to" in message)) {
      return undefined;
    }

    const to = (message as { readonly to: unknown }).to;
    if (typeof to === "string") {
      if (to.length === 0) {
        return undefined;
      }

      tokens.push(to);
    } else if (Array.isArray(to) && to.length > 0) {
      for (const entry of to) {
        if (typeof entry !== "string" || entry.length === 0) {
          return undefined;
        }

        tokens.push(entry);
      }
    } else {
      return undefined;
    }
  }

  return tokens;
};

/** Checks whether every token in the request has an unexpired Clots verification in this isolate. */
const allTokensVerified = (tokens: ReadonlyArray<string>, now: number): boolean => {
  for (const token of tokens) {
    const expiresAt = verifiedTokens.get(token);
    if (expiresAt === undefined) {
      return false;
    }

    if (expiresAt <= now) {
      verifiedTokens.delete(token);

      return false;
    }
  }

  // Refresh LRU recency while preserving each token's original verification expiry.
  for (const token of tokens) {
    const expiresAt = verifiedTokens.get(token);
    if (expiresAt !== undefined) {
      verifiedTokens.delete(token);
      verifiedTokens.set(token, expiresAt);
    }
  }

  return true;
};

/** Records one token that Expo explicitly confirmed belongs to the Clots app, keeping the cache bounded. */
const rememberVerifiedToken = (token: string, now: number) => {
  verifiedTokens.delete(token);
  verifiedTokens.set(token, now + VERIFIED_TOKEN_TTL_MS);

  if (verifiedTokens.size <= MAX_VERIFIED_TOKENS) {
    return;
  }

  for (const [token, tokenExpiresAt] of verifiedTokens) {
    if (tokenExpiresAt <= now) {
      verifiedTokens.delete(token);
    }
  }

  while (verifiedTokens.size > MAX_VERIFIED_TOKENS) {
    const oldest = verifiedTokens.keys().next().value;
    if (oldest === undefined) {
      break;
    }

    verifiedTokens.delete(oldest);
  }
};

/** The secret and the binding of the worker. */
export interface Env {
  /** An access token of the Expo account that owns the Clots app. */
  readonly EXPO_ACCESS_TOKEN: string;
  /** Counts the requests of each sender. `wrangler.toml` sets how many a sender can make. */
  readonly SENDER_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/** The answer of Expo to a push that it refuses as a whole. */
interface ExpoRefusal {
  readonly errors?: ReadonlyArray<{
    readonly code?: string;
    readonly metadata?: { readonly experienceId?: string };
  }>;
}

/** Sends the notifications to Expo, with the access token or without it. */
const sendToExpo = (body: string, accessToken?: string) =>
  fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(accessToken === undefined ? {} : { Authorization: `Bearer ${accessToken}` }),
    },
    body,
  });

/** Checks whether Expo refused the push only because it is for the Clots app and has no token. */
const isForClotsApp = (refusal: ExpoRefusal) => {
  const error = refusal.errors?.[0];

  return error?.code === "UNAUTHORIZED" && error.metadata?.experienceId === CLOTS_APP;
};

/**
 * Passes one request of a Clots server on to Expo and gives the answer of Expo back. The request
 * and the answer have the format of the Expo push service.
 */
export async function relayPush(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Send a POST request with the notifications.", { status: 405 });
  }

  // One sender must not use up the pushes of all operators. A Clots server sends one request for each turn of a bot.
  const sender = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const { success: withinLimit } = await env.SENDER_LIMIT.limit({ key: sender });
  if (!withinLimit) {
    return new Response("Too many requests. Try again in a minute.", { status: 429 });
  }

  const body = await request.text();
  if (body.length > MAX_BODY_LENGTH) {
    return new Response("The request is too large.", { status: 413 });
  }

  const now = Date.now();
  const tokens = extractPushTokens(body);
  if (tokens !== undefined && allTokensVerified(tokens, now)) {
    return sendToExpo(body, env.EXPO_ACCESS_TOKEN);
  }

  /**
   * The first try has no token, so Expo itself tells which app the phones belong to. The token
   * must not open the other apps of the Expo account, and Expo has no other way to ask this.
   */
  const withoutToken = await sendToExpo(body);
  if (withoutToken.status !== 403) {
    return withoutToken;
  }

  const refusal = (await withoutToken.clone().json()) as ExpoRefusal;
  if (!isForClotsApp(refusal)) {
    return withoutToken;
  }

  /**
   * Expo refuses a request as a whole and names only one app. That refusal vouches for a token
   * only when it is the single token of the request. In a request with more tokens, one of them
   * can belong to another app of the Expo account, and the cache must never hold such a token.
   */
  const uniqueTokens = new Set(tokens);
  if (uniqueTokens.size === 1) {
    const [token] = uniqueTokens;
    rememberVerifiedToken(token!, now);
  }

  return sendToExpo(body, env.EXPO_ACCESS_TOKEN);
}

export default { fetch: relayPush };
