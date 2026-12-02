import { expect, test } from "bun:test";

import { isAllowedOrigin } from "./OriginCheck.ts";

const tailnetUrl = "https://clots-titus.tail1234.ts.net";
const allowed = (origin: string | undefined, host = "clots-titus.tail1234.ts.net") =>
  isAllowedOrigin(origin, host, tailnetUrl);

test("the mobile app and other servers send no Origin, and get in", () => {
  expect(allowed(undefined)).toBe(true);
});

test("the desktop app's page and a development server on loopback get in", () => {
  expect(allowed("http://127.0.0.1:4587")).toBe(true);
  expect(allowed("http://localhost:5173")).toBe(true);
});

test("a clots page on the same tailnet gets in, linked or not", () => {
  expect(allowed("https://clots-titus.tail1234.ts.net")).toBe(true);
  expect(allowed("https://clots-mbp.tail1234.ts.net")).toBe(true);
});

test("a page of another website or another tailnet is refused", () => {
  expect(allowed("https://evil.example")).toBe(false);
  expect(allowed("https://clots.tail9999.ts.net")).toBe(false);
  expect(allowed("http://clots-mbp.tail1234.ts.net")).toBe(false);
  expect(allowed("https://evil.example.tail1234.ts.net.evil.example")).toBe(false);
  expect(allowed("null")).toBe(false);
});

test("without remote access, only loopback and the server's own host get in", () => {
  expect(isAllowedOrigin("https://clots-mbp.tail1234.ts.net", "127.0.0.1:4587", undefined)).toBe(
    false,
  );
  expect(isAllowedOrigin("http://192.168.1.5:4587", "192.168.1.5:4587", undefined)).toBe(true);
});
