import { SERVER_PATH, normalizeServerUrl, type ServerDescriptor } from "@clots/contracts";
import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { Sidecar } from "../sidecar/Sidecar.ts";
import { Peers } from "./Peers.ts";

/** Describes this server over plain HTTP, so another server can check that it reached this one before a link. */
export const ServerRouteLayer = HttpRouter.add(
  "GET",
  SERVER_PATH,
  Effect.gen(function* () {
    const peers = yield* Peers;
    const remote = yield* (yield* Sidecar).status;
    const descriptor: ServerDescriptor = {
      name: peers.ownName,
      ...(remote.url === undefined ? {} : { url: normalizeServerUrl(remote.url) }),
    };

    return HttpServerResponse.jsonUnsafe(descriptor);
  }),
);
