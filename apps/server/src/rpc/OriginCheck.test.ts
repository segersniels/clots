import { ClotsRpcs, RPC_PATH } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { Sidecar } from "../sidecar/Sidecar.ts";
import { isAllowedRequest, OriginCheckLayer } from "./OriginCheck.ts";

const tailnetUrl = "https://clots-titus.tail1234.ts.net";
const allowed = (origin: string | undefined, host = "clots-titus.tail1234.ts.net") =>
  isAllowedRequest(origin, host, tailnetUrl);

test("the mobile app and other servers send no Origin, and get in", () => {
  expect(allowed(undefined)).toBe(true);
  expect(allowed(undefined, "127.0.0.1:4587")).toBe(true);
});

test("the desktop app's page and a development server on loopback get in", () => {
  expect(allowed("http://127.0.0.1:4587", "127.0.0.1:4587")).toBe(true);
  expect(allowed("http://localhost:5173", "localhost:5173")).toBe(true);
});

test("a clots page on the same tailnet gets in, linked or not", () => {
  expect(allowed("https://clots-titus.tail1234.ts.net")).toBe(true);
  expect(allowed("https://clots-mbp.tail1234.ts.net")).toBe(true);
  expect(allowed("http://127.0.0.1:4587")).toBe(true);
});

test("a page of another website or another tailnet is refused", () => {
  expect(allowed("https://evil.example")).toBe(false);
  expect(allowed("https://clots.tail9999.ts.net")).toBe(false);
  expect(allowed("http://clots-mbp.tail1234.ts.net")).toBe(false);
  expect(allowed("https://evil.example.tail1234.ts.net.evil.example")).toBe(false);
  expect(allowed("null")).toBe(false);
});

test("a website whose name points at 127.0.0.1 is refused, with or without an Origin", () => {
  expect(allowed("http://evil.example:4587", "evil.example:4587")).toBe(false);
  expect(allowed(undefined, "evil.example:4587")).toBe(false);
  expect(allowed("http://192.168.1.5:4587", "192.168.1.5:4587")).toBe(false);
  expect(isAllowedRequest(undefined, undefined, tailnetUrl)).toBe(false);
});

test("without remote access, only loopback gets in", () => {
  expect(isAllowedRequest("https://clots-mbp.tail1234.ts.net", "127.0.0.1:4587", undefined)).toBe(
    false,
  );
  expect(isAllowedRequest(undefined, "clots-titus.tail1234.ts.net", undefined)).toBe(false);
  expect(isAllowedRequest("http://127.0.0.1:4587", "127.0.0.1:4587", undefined)).toBe(true);
});

/** Runs a server with the check in front of the RPC socket, and gives its address. No RPC answers: the tests open the socket only. */
const withCheckedServer = <A>(use: (address: string) => Promise<A>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      return yield* Effect.promise(() => use(address));
    }).pipe(
      Effect.provide(
        HttpRouter.serve(
          Layer.merge(
            RpcServer.layer(ClotsRpcs).pipe(
              Layer.provide(RpcServer.layerProtocolWebsocket({ path: RPC_PATH })),
              Layer.provide(RpcSerialization.layerJson),
              Layer.provide(ClotsRpcs.toLayer({} as never)),
            ),
            OriginCheckLayer,
          ),
          { disableLogger: true, disableListenLog: true },
        ).pipe(
          Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })),
          Layer.provide(
            Layer.mock(Sidecar, {
              status: Effect.succeed({ state: "ready" as const, url: tailnetUrl }),
            }),
          ),
        ),
      ),
      Effect.scoped,
    ),
  );

test("a socket to /rpc opens for the desktop page and the tailnet, and not after DNS rebinding", async () => {
  const opens = await withCheckedServer((address) => {
    /** Opens the RPC socket with the given headers, and tells whether it opened. */
    const open = (headers: Record<string, string>) =>
      new Promise<boolean>((resolve) => {
        const socket = new WebSocket(`${address.replace("http", "ws")}${RPC_PATH}`, {
          headers,
        } as never);
        socket.onopen = () => {
          resolve(true);
          socket.close();
        };
        socket.onerror = () => resolve(false);
      });

    return Promise.all([
      open({ origin: address }),
      open({ host: "clots-titus.tail1234.ts.net", origin: "https://clots-mbp.tail1234.ts.net" }),
      open({ host: "clots-titus.tail1234.ts.net" }),
      open({ host: "evil.example:4587", origin: "http://evil.example:4587" }),
      open({ origin: "https://evil.example" }),
      open({ host: "evil.example:4587" }),
    ]);
  });

  expect(opens).toEqual([true, true, true, false, false, false]);
});
