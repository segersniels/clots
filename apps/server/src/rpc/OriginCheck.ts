import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { Sidecar } from "../sidecar/Sidecar.ts";

/** The hosts of the desktop app's page and of a development server. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Checks whether a page may use this server. Tailscale checks the device, not the website, so without
 * this check any page in the operator's browser could open a socket to clots. The mobile app and other
 * servers send no `Origin`. The desktop app's page is on loopback. Every clots page of the operator is
 * on the same tailnet domain as this server, linked or not, because an app also shows unlinked servers.
 */
export const isAllowedOrigin = (
  origin: string | undefined,
  host: string | undefined,
  tailnetUrl: string | undefined,
) => {
  if (origin === undefined) {
    return true;
  }

  const page = URL.parse(origin);
  if (page === null) {
    return false;
  }

  if (LOOPBACK_HOSTS.has(page.hostname) || page.host === host) {
    return true;
  }

  // The tailnet domain is the address without the machine's own name, such as `tail1234.ts.net`.
  const tailnetDomain = tailnetUrl === undefined ? undefined : URL.parse(tailnetUrl)?.hostname;
  if (tailnetDomain === undefined) {
    return false;
  }

  const domain = tailnetDomain.slice(tailnetDomain.indexOf(".") + 1);

  return page.protocol === "https:" && page.hostname.endsWith(`.${domain}`);
};

/** Refuses every request from a page that `isAllowedOrigin` does not allow. */
export const OriginCheckLayer = HttpRouter.middleware(
  Effect.gen(function* () {
    const sidecar = yield* Sidecar;

    return (handle) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const remote = yield* sidecar.status;
        if (!isAllowedOrigin(request.headers.origin, request.headers.host, remote.url)) {
          return HttpServerResponse.text("clots: this page may not use this server", {
            status: 403,
          });
        }

        return yield* handle;
      });
  }),
  { global: true },
);
