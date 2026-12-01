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

  return sendToExpo(body, env.EXPO_ACCESS_TOKEN);
}

export default { fetch: relayPush };
