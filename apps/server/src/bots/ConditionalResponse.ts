import { DateTime, Result } from "effect";
import { Headers, HttpServerResponse, type HttpServerRequest } from "effect/http";

/** Validates an `If-None-Match` entity-tag list, allowing commas inside quoted tags. */
const ENTITY_TAG_LIST = /^[\s,]*(?:(?:W\/)?"[^"]*"\s*(?:,[\s,]*|$))*$/;

/** Extracts individual weak or strong entity-tags from a validated header value. */
const ENTITY_TAG = /(?:W\/)?"[^"]*"/g;

/** Headers a `304 Not Modified` response repeats from the `200` response (RFC 9110 §15.4.5). */
const NOT_MODIFIED_HEADERS = [
  "cache-control",
  "content-location",
  "date",
  "etag",
  "expires",
  "last-modified",
  "vary",
] as const;

/** Removes a leading weak validator prefix (`W/`) for weak entity-tag comparison. */
const stripWeakPrefix = (tag: string) => {
  const trimmed = tag.trim();

  return /^w\//i.test(trimmed) ? trimmed.slice(2) : trimmed;
};

/** Checks whether an `If-None-Match` header matches `etag` using weak comparison (RFC 9110 §13.1.2). */
const matchesIfNoneMatch = (ifNoneMatch: string, etag: string | undefined) => {
  if (ifNoneMatch.trim() === "*") {
    return true;
  }

  if (etag === undefined || !ENTITY_TAG_LIST.test(ifNoneMatch)) {
    return false;
  }

  const normalized = stripWeakPrefix(etag);

  return (
    ifNoneMatch.match(ENTITY_TAG)?.some((candidate) => stripWeakPrefix(candidate) === normalized) ??
    false
  );
};

/**
 * Checks whether a resource is unchanged relative to `If-Modified-Since` (RFC 9110 §13.1.3).
 * An unparseable or missing date disables the precondition so the full response is served.
 */
const isNotModifiedSince = (ifModifiedSince: string, lastModified: string | undefined) => {
  if (lastModified === undefined) {
    return false;
  }

  const sinceDate = Headers.parseHttpDate(ifModifiedSince);
  if (Result.isFailure(sinceDate)) {
    return false;
  }

  const lastModifiedDate = Headers.parseHttpDate(lastModified);

  return (
    Result.isSuccess(lastModifiedDate) &&
    DateTime.toEpochMillis(lastModifiedDate.success) <= DateTime.toEpochMillis(sinceDate.success)
  );
};

/** Builds a `304 Not Modified` response carrying the validators and caching metadata from `response`. */
const notModifiedResponse = (response: HttpServerResponse.HttpServerResponse) => {
  const headers: Record<string, string> = {};
  for (const name of NOT_MODIFIED_HEADERS) {
    const value = response.headers[name];
    if (value !== undefined) {
      headers[name] = value;
    }
  }

  return HttpServerResponse.empty({ status: 304, headers });
};

/**
 * Resolves the MIME content type for a file path from Bun's built-in table.
 * Passing this explicitly to `HttpServerResponse.file` populates `Content-Type` before
 * response middleware runs, which lets HTTP compression detect compressible file types.
 */
export const fileContentType = (path: string) => Bun.file(path).type;

/**
 * Evaluates `If-None-Match` and `If-Modified-Since` against `response`'s `ETag` and `Last-Modified`.
 * Returns `304 Not Modified` when the client's cached representation is still current, or `response`
 * unchanged otherwise. Follows RFC 9110 §13.1.3 by ignoring `If-Modified-Since` when `If-None-Match` is present.
 *
 * This module copies `matchesIfNoneMatch`, `isModifiedSince` and `notModifiedHeaders` from Effect's
 * `effect/src/http/HttpStaticServer.ts`, because Effect does not export them. Keep the two in sync.
 */
export const withConditionalNotModified = (
  request: HttpServerRequest.HttpServerRequest,
  response: HttpServerResponse.HttpServerResponse,
) => {
  const ifNoneMatch = request.headers["if-none-match"];
  if (ifNoneMatch !== undefined) {
    return matchesIfNoneMatch(ifNoneMatch, response.headers.etag)
      ? notModifiedResponse(response)
      : response;
  }

  const ifModifiedSince = request.headers["if-modified-since"];
  if (
    ifModifiedSince !== undefined &&
    isNotModifiedSince(ifModifiedSince, response.headers["last-modified"])
  ) {
    return notModifiedResponse(response);
  }

  return response;
};
