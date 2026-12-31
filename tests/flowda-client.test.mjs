import test from "node:test";
import assert from "node:assert/strict";
import { retryAfterMs } from "../src/flowda-client.mjs";

test("parses Retry-After seconds", () => {
  assert.equal(retryAfterMs("2.5"), 2500);
});

test("parses Retry-After HTTP dates and caps the wait", () => {
  const nowMs = Date.parse("2026-12-31T00:00:00.000Z");
  assert.equal(
    retryAfterMs("Fri, 01 Jan 2027 00:00:00 GMT", { nowMs, maxMs: 60_000 }),
    60_000,
  );
});

test("ignores malformed Retry-After values", () => {
  assert.equal(retryAfterMs("soon"), null);
  assert.equal(retryAfterMs(""), null);
});
