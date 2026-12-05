import type { BotId } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botFileUrl, readMediaSource } from "./files.ts";

test("an absolute path is a file on the host, with or without file://", () => {
  expect(readMediaSource("/tmp/shot.png")).toEqual({
    path: "/tmp/shot.png",
    onHost: true,
    video: false,
  });
  expect(readMediaSource("file:///tmp/My%20Shot.MOV")).toEqual({
    path: "/tmp/My Shot.MOV",
    onHost: true,
    video: true,
  });
});

test("a web address and a protocol-relative address are not on the host", () => {
  expect(readMediaSource("https://example.com/clip.mp4")).toMatchObject({
    onHost: false,
    video: true,
  });
  expect(readMediaSource("//example.com/shot.png").onHost).toBe(false);
});

test("a broken escape keeps the path as written", () => {
  expect(readMediaSource("/tmp/100%.png").path).toBe("/tmp/100%.png");
});

test("the file address encodes the path", () => {
  expect(botFileUrl("https://host.ts.net", "b1" as BotId, "/tmp/My Shot.png")).toBe(
    "https://host.ts.net/files/b1?path=%2Ftmp%2FMy%20Shot.png",
  );
});
