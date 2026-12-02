/** How long a lost connection waits before the apps show its server as offline. A short drop stays calm. */
export const OFFLINE_AFTER_MS = 20_000;

/** How a connection to a server goes. See `connectionPhase`. */
export type ConnectionPhase = "connecting" | "connected" | "reconnecting" | "offline";

/**
 * Gives the phase of a connection. It is `connecting` until the first attempt fails, `reconnecting` while
 * it is lost for less than `OFFLINE_AFTER_MS`, and `offline` after that. `lostAt` is the time that the
 * connection was lost or the first attempt failed, or `null` when nothing failed yet.
 */
export const connectionPhase = (
  connected: boolean,
  lostAt: number | null,
  now: number,
): ConnectionPhase => {
  if (connected) {
    return "connected";
  }

  if (lostAt === null) {
    return "connecting";
  }

  return now - lostAt < OFFLINE_AFTER_MS ? "reconnecting" : "offline";
};

/**
 * Builds the form of a server address that identifies the server: scheme and host in lowercase, with
 * no path or trailing slash. An address without a scheme is `https`. Two spellings of one address give
 * the same string. Contracts run without the `URL` global, so this reads the address by hand.
 */
export const normalizeServerUrl = (address: string) => {
  const trimmed = address.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const [scheme = "", rest = ""] = withScheme.split("://");
  const [host = ""] = rest.split(/[/?#]/);

  return `${scheme.toLowerCase()}://${host.toLowerCase()}`;
};
