import crypto from "node:crypto";

export class WebhookVerificationError extends Error {
  constructor(message, code = "WEBHOOK_VERIFICATION_FAILED") {
    super(message);
    this.name = "WebhookVerificationError";
    this.code = code;
  }
}

export function parseWatchSignature(header) {
  if (typeof header !== "string" || !header.trim()) {
    throw new WebhookVerificationError("X-Watch-Signature is missing", "MISSING_SIGNATURE");
  }
  const values = {};
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    values[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  }
  if (!/^\d+$/.test(values.t ?? "") || !/^[a-f0-9]{64}$/.test(values.v1 ?? "")) {
    throw new WebhookVerificationError("X-Watch-Signature must be t=<unix>,v1=<hex>", "MALFORMED_SIGNATURE");
  }
  return { timestamp: Number(values.t), digest: values.v1 };
}

function constantTimeHexEqual(left, right) {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function verifyWatchWebhook({
  rawBody,
  signature,
  secret,
  eventHeader,
  eventId,
  expectedEvent = "watch.change_detected",
  timestampToleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
} = {}) {
  if (!secret) throw new WebhookVerificationError("Webhook secret is not configured", "MISSING_SECRET");
  if (rawBody === undefined || rawBody === null) {
    throw new WebhookVerificationError("Raw request body is required", "MISSING_RAW_BODY");
  }
  const parsedSignature = parseWatchSignature(signature);
  if (Math.abs(Number(nowSeconds) - parsedSignature.timestamp) > Number(timestampToleranceSeconds)) {
    throw new WebhookVerificationError("Webhook timestamp is outside the allowed tolerance", "STALE_SIGNATURE");
  }
  const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const signedPayload = Buffer.concat([
    Buffer.from(`${parsedSignature.timestamp}.`, "utf8"),
    bodyBuffer,
  ]);
  const expectedDigest = crypto.createHmac("sha256", secret).update(signedPayload).digest("hex");
  if (!constantTimeHexEqual(expectedDigest, parsedSignature.digest)) {
    throw new WebhookVerificationError("Webhook signature does not match", "INVALID_SIGNATURE");
  }

  let payload;
  try {
    payload = JSON.parse(bodyBuffer.toString("utf8"));
  } catch {
    throw new WebhookVerificationError("Webhook body is not valid JSON", "INVALID_JSON");
  }
  const payloadEvent = payload?.event;
  const receivedEvent = eventHeader || payloadEvent;
  if (receivedEvent !== expectedEvent || (eventHeader && payloadEvent && payloadEvent !== eventHeader)) {
    throw new WebhookVerificationError(`Unexpected event: ${receivedEvent || "missing"}`, "UNEXPECTED_EVENT");
  }
  const stableEventId = eventId || payload?.event_id || payload?.id;
  if (!stableEventId) {
    throw new WebhookVerificationError("X-Flowda-Event-Id is missing", "MISSING_EVENT_ID");
  }
  return {
    event: receivedEvent,
    eventId: String(stableEventId),
    payload,
    timestamp: parsedSignature.timestamp,
  };
}

export class MemoryEventStore {
  #ids = new Set();

  claim(eventId) {
    const key = String(eventId);
    if (this.#ids.has(key)) return false;
    this.#ids.add(key);
    return true;
  }

  has(eventId) {
    return this.#ids.has(String(eventId));
  }
}

export function claimEvent(eventStore, eventId) {
  if (!eventStore || typeof eventStore.claim !== "function") {
    throw new TypeError("eventStore.claim(eventId) is required");
  }
  return eventStore.claim(eventId);
}
