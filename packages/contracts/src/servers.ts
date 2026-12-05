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

/** The parts of an HTTP response that `findProbeError` reads. The `Response` of each runtime fits. */
export interface ProbeResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

/**
 * Reads what a server answered at `SERVER_PATH`, when an app checks an address before it connects.
 * Returns what went wrong, or `null` when a clots server answered.
 */
export const findProbeError = async (response: ProbeResponse): Promise<string | null> => {
  if (response.status === 403) {
    const body = await response.text().catch(() => "");

    return body.includes("not admitted")
      ? "This Tailscale account is not admitted"
      : "Access denied (HTTP 403)";
  }

  if (response.status === 502 || response.status === 503) {
    return `Server not reachable behind Tailscale (HTTP ${response.status})`;
  }

  if (!response.ok) {
    return `HTTP ${response.status}`;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const descriptor = (await response.json().catch(() => null)) as { name?: unknown } | null;

    return typeof descriptor?.name === "string" ? null : "Not a clots server";
  }

  // Older clots servers without `/server` fall back to the SPA shell.
  const html = await response.text().catch(() => "");

  return html.includes("<title>clots</title>") ? null : "Not a clots server";
};
