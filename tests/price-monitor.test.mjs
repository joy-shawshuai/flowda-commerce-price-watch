import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeWatchPrice,
  comparePriceText,
  extractPrice,
} from "../src/price-monitor.mjs";

test("extracts common currency formats", () => {
  assert.deepEqual(extractPrice("$1,299.99"), {
    amount: 1299.99,
    currency: "USD",
    raw: "$1,299.99",
    text: "$1,299.99",
  });
  assert.equal(extractPrice("EUR 1.234,50")?.amount, 1234.5);
  assert.equal(extractPrice("¥7,999")?.amount, 7999);
  assert.equal(extractPrice("JPY 7,999")?.currency, "JPY");
  assert.equal(extractPrice("Price: 79.00")?.amount, 79);
});

test("detects a price drop and applies a threshold", () => {
  const result = comparePriceText("$100.00", "$79.00", { minDropPercent: 10 });
  assert.equal(result.available, true);
  assert.equal(result.direction, "down");
  assert.equal(result.change_amount, -21);
  assert.equal(result.change_percent, -21);
  assert.equal(result.drop_amount, 21);
  assert.equal(result.drop_percent, 21);
  assert.equal(result.alert, true);
});

test("does not alert for an increase or a small drop", () => {
  assert.equal(comparePriceText("$100", "$105").alert, false);
  assert.equal(comparePriceText("$100", "$99", { minDropPercent: 2 }).alert, false);
});

test("reads unified diff text from a watch event", () => {
  const result = analyzeWatchPrice({
    data: {
      diff: "- $100.00\\n+ $79.00",
      check: { changed: true },
    },
  }, { minDropPercent: 10 });
  assert.equal(result.alert, true);
  assert.equal(result.after_price, 79);
});

test("reads actual newline separated unified diff text", () => {
  const result = analyzeWatchPrice({
    data: { diff: "- EUR 1.234,50\n+ EUR 999,00" },
  });
  assert.equal(result.before_price, 1234.5);
  assert.equal(result.after_price, 999);
  assert.equal(result.direction, "down");
});

test("marks events without two prices as unparsed", () => {
  const result = analyzeWatchPrice({
    data: { diff: "old text\\nnew text" },
  });
  assert.equal(result.available, false);
  assert.equal(result.reason, "price_values_not_found");
});
