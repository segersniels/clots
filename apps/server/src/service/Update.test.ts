import { afterEach, expect, test } from "bun:test";

import { clearReleaseCache, updateInfo } from "./Update.ts";

const realFetch = globalThis.fetch;
const realDateNow = Date.now;

afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realDateNow;
  clearReleaseCache();
});

const releaseResponse = (tag: string, etag: string) =>
  Response.json(
    {
      tag_name: tag,
      html_url: `https://github.com/segersniels/clots/releases/tag/${tag}`,
      assets: [],
    },
    { headers: { ETag: etag } },
  );

test("sends If-None-Match and reuses the cached release when GitHub answers 304", async () => {
  let now = 1_000_000;
  Date.now = () => now;

  const ifNoneMatchHeaders: Array<string | null> = [];
  const answers = [
    releaseResponse("v9.9.9", 'W/"etag-v1"'),
    new Response(null, { status: 304, headers: { ETag: 'W/"etag-v1"' } }),
  ];
  let call = 0;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    ifNoneMatchHeaders.push(new Headers(init?.headers).get("If-None-Match"));

    return answers[call++]!;
  }) as typeof fetch;

  const first = await updateInfo();
  expect(first.latest).toEqual({
    version: "9.9.9",
    url: "https://github.com/segersniels/clots/releases/tag/v9.9.9",
  });

  // Within the check interval, cached info is returned without calling GitHub.
  const cached = await updateInfo();
  expect(cached.latest).toEqual(first.latest);
  expect(ifNoneMatchHeaders).toEqual([null]);

  // After the interval elapses, revalidation sends If-None-Match and reuses the release on 304.
  now += 60_001;
  const revalidated = await updateInfo();
  expect(revalidated.latest).toEqual(first.latest);
  expect(ifNoneMatchHeaders).toEqual([null, 'W/"etag-v1"']);

  // The 304 also refreshes the check interval so immediate callers do not re-fetch.
  const afterRevalidate = await updateInfo();
  expect(afterRevalidate.latest).toEqual(first.latest);
  expect(ifNoneMatchHeaders).toEqual([null, 'W/"etag-v1"']);
});

test("updates the cached release and ETag when GitHub returns a new release", async () => {
  let now = 2_000_000;
  Date.now = () => now;

  const ifNoneMatchHeaders: Array<string | null> = [];
  const answers = [
    releaseResponse("v9.9.9", 'W/"etag-v1"'),
    releaseResponse("v10.0.0", 'W/"etag-v2"'),
    new Response(null, { status: 304 }),
  ];
  let call = 0;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    ifNoneMatchHeaders.push(new Headers(init?.headers).get("If-None-Match"));

    return answers[call++]!;
  }) as typeof fetch;

  const first = await updateInfo();
  expect(first.latest?.version).toBe("9.9.9");

  now += 60_001;
  const second = await updateInfo();
  expect(second.latest?.version).toBe("10.0.0");

  now += 60_001;
  const third = await updateInfo();
  expect(third.latest?.version).toBe("10.0.0");
  expect(ifNoneMatchHeaders).toEqual([null, 'W/"etag-v1"', 'W/"etag-v2"']);
});

test("keeps the previous ETag when a conditional check fails transiently", async () => {
  let now = 3_000_000;
  Date.now = () => now;

  const ifNoneMatchHeaders: Array<string | null> = [];
  const answers = [
    releaseResponse("v9.9.9", 'W/"etag-v1"'),
    new Response("error", { status: 503 }),
    new Response(null, { status: 304 }),
  ];
  let call = 0;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    ifNoneMatchHeaders.push(new Headers(init?.headers).get("If-None-Match"));

    return answers[call++]!;
  }) as typeof fetch;

  const first = await updateInfo();
  expect(first.latest?.version).toBe("9.9.9");

  now += 60_001;
  const failed = await updateInfo();
  expect(failed.latest).toBeUndefined();

  // Because the failed check was not kept, the next call retries immediately with the saved ETag.
  const recovered = await updateInfo();
  expect(recovered.latest?.version).toBe("9.9.9");
  expect(ifNoneMatchHeaders).toEqual([null, 'W/"etag-v1"', 'W/"etag-v1"']);
});
