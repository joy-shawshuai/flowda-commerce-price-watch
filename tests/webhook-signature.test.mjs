import test from "node:test";
import assert from "node:assert/strict";
import {
  MemoryEventStore,
  claimEvent,
  parseWatchSignature,
  verifyWatchWebhook,
  WebhookVerificationError,
} from "../src/watch-webhook.mjs";

const rawBody = JSON.stringify({
  event: "watch.change_detected",
  delivered_at: 1793234266,
  data: {
    job: {
      job_id: "job_example000000000000",
      url: "https://www.example.com/pricing",
      status: "active",
    },
    check: {
      check_id: "chk_example000000000000",
      changed: true,
    },
  },
});

test("parses the Flowda signature header", () => {
  assert.deepEqual(
    parseWatchSignature("t=1793234266,v1=06f172a6db59be1f62a69db93093142030d79fec915cb025d7704e98c34b497d"),
    {
      timestamp: 1793234266,
      digest: "06f172a6db59be1f62a69db93093142030d79fec915cb025d7704e98c34b497d",
    },
  );
});

test("verifies the official known vector", () => {
  const verified = verifyWatchWebhook({
    rawBody,
    signature: "t=1793234266,v1=06f172a6db59be1f62a69db93093142030d79fec915cb025d7704e98c34b497d",
    secret: "whsec_EXAMPLEsecret",
    eventHeader: "watch.change_detected",
    eventId: "job_example000000000000",
    nowSeconds: 1793234266,
  });
  assert.equal(verified.event, "watch.change_detected");
  assert.equal(verified.eventId, "job_example000000000000");
  assert.equal(verified.payload.data.check.changed, true);
});

test("rejects stale timestamps before parsing the body", () => {
  assert.throws(
    () => verifyWatchWebhook({
      rawBody,
      signature: "t=1793234266,v1=06f172a6db59be1f62a69db93093142030d79fec915cb025d7704e98c34b497d",
      secret: "whsec_EXAMPLEsecret",
      eventHeader: "watch.change_detected",
      eventId: "event-1",
      nowSeconds: 1793235000,
      timestampToleranceSeconds: 300,
    }),
    (error) => error instanceof WebhookVerificationError && error.code === "STALE_SIGNATURE",
  );
});

test("rejects an invalid signature", () => {
  assert.throws(
    () => verifyWatchWebhook({
      rawBody,
      signature: "t=1793234266,v1=0000000000000000000000000000000000000000000000000000000000000000",
      secret: "whsec_EXAMPLEsecret",
      eventHeader: "watch.change_detected",
      eventId: "event-1",
      nowSeconds: 1793234266,
    }),
    (error) => error instanceof WebhookVerificationError && error.code === "INVALID_SIGNATURE",
  );
});

test("claims an event only once", () => {
  const store = new MemoryEventStore();
  assert.equal(claimEvent(store, "event-1"), true);
  assert.equal(claimEvent(store, "event-1"), false);
  assert.equal(store.has("event-1"), true);
});
