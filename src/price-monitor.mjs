function normalizeText(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (Array.isArray(value)) return value.map(normalizeText).filter(Boolean).join(" ");
  if (typeof value === "object") {
    return Object.values(value).map(normalizeText).filter(Boolean).join(" ");
  }
  return String(value).trim();
}

function parseNumber(value) {
  let number = String(value).replace(/[\s\u00a0]/g, "");
  if (number.includes(",") && number.includes(".")) {
    const lastComma = number.lastIndexOf(",");
    const lastDot = number.lastIndexOf(".");
    if (lastComma > lastDot) {
      number = number.replace(/\./g, "").replace(",", ".");
    } else {
      number = number.replace(/,/g, "");
    }
  } else if (number.includes(",")) {
    const decimals = number.split(",").at(-1);
    number = decimals.length <= 2 ? number.replace(",", ".") : number.replace(/,/g, "");
  }
  const amount = Number(number);
  return Number.isFinite(amount) ? amount : null;
}

function detectCurrency(text) {
  if (/\bJPY\b/i.test(text)) return "JPY";
  if (/\bCNY\b|\bRMB\b|元/i.test(text)) return "CNY";
  if (/\bUSD\b|US\s*\$|\$/i.test(text)) return "USD";
  if (/\bEUR\b|€/i.test(text)) return "EUR";
  if (/\bGBP\b|£/i.test(text)) return "GBP";
  if (/¥/i.test(text)) return "CNY";
  return null;
}

export function extractPrice(value) {
  const text = normalizeText(value);
  if (!text) return null;

  const currencyMatch = text.match(
    /(?:US\s*\$|USD|\$|EUR|€|GBP|£|CNY|RMB|JPY|¥|元)\s*\d[\d\s,.]*|\d[\d\s,.]*\s*(?:USD|EUR|€|GBP|£|CNY|RMB|JPY|¥|元)/i,
  );
  const numberMatch = currencyMatch?.[0]?.match(/\d[\d\s,.]*/)?.[0]
    ?? text.match(/\d[\d\s,.]*(?:\.\d{1,2})?/)?.[0];
  const rawMatch = currencyMatch?.[0]?.trim()
    ?? text.match(/(?:US\s*\$|USD|EUR|€|GBP|£|CNY|RMB|JPY|¥|元)?\s*\d[\d\s,.]*/i)?.[0]?.trim();
  if (!numberMatch) return null;

  const amount = parseNumber(numberMatch);
  if (amount === null) return null;
  return {
    amount,
    currency: detectCurrency(currencyMatch?.[0] ?? text),
    raw: rawMatch ?? numberMatch.trim(),
    text,
  };
}

function firstValue(object, keys) {
  for (const key of keys) {
    if (object?.[key] !== undefined && object?.[key] !== null && object?.[key] !== "") {
      return object[key];
    }
  }
  return undefined;
}

function diffTexts(diff) {
  if (!diff) return { before: undefined, after: undefined };
  if (typeof diff === "object" && !Array.isArray(diff)) {
    return {
      before: firstValue(diff, ["before", "old", "previous", "from", "old_value", "previous_value"]),
      after: firstValue(diff, ["after", "new", "current", "to", "new_value", "current_value"]),
    };
  }
  const lines = String(diff).split(/\r?\n|\\n/);
  const before = lines
    .filter((line) => line.startsWith("-") && !line.startsWith("---"))
    .map((line) => line.slice(1).trim())
    .join(" ");
  const after = lines
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1).trim())
    .join(" ");
  return { before: before || undefined, after: after || undefined };
}

export function comparePriceText(previousText, currentText, {
  minDropPercent = 0,
  minDropAmount = 0,
} = {}) {
  const previous = extractPrice(previousText);
  const current = extractPrice(currentText);
  if (!previous || !current || previous.amount <= 0) {
    return {
      available: false,
      alert: false,
      direction: "unknown",
      reason: "price_values_not_found",
      before_price: previous?.amount ?? null,
      after_price: current?.amount ?? null,
      currency: current?.currency ?? previous?.currency ?? null,
      change_amount: null,
      change_percent: null,
      drop_amount: null,
      drop_percent: null,
    };
  }

  const changeAmount = Number((current.amount - previous.amount).toFixed(2));
  const changePercent = Number(((changeAmount / previous.amount) * 100).toFixed(2));
  const direction = changeAmount < 0 ? "down" : changeAmount > 0 ? "up" : "unchanged";
  const dropPercent = Math.abs(Math.min(changePercent, 0));
  const dropAmount = Math.abs(Math.min(changeAmount, 0));
  const alert = direction === "down"
    && dropPercent >= Number(minDropPercent)
    && dropAmount >= Number(minDropAmount);

  return {
    available: true,
    alert,
    direction,
    reason: alert ? "drop_threshold_met" : "drop_threshold_not_met",
    before_price: previous.amount,
    after_price: current.amount,
    currency: current.currency ?? previous.currency ?? null,
    change_amount: changeAmount,
    change_percent: changePercent,
    drop_amount: dropAmount,
    drop_percent: dropPercent,
    before_text: previous.text,
    after_text: current.text,
  };
}

export function analyzeWatchPrice(payload, options = {}) {
  const data = payload?.data ?? {};
  const check = data.check ?? {};
  const diff = diffTexts(data.diff ?? check.diff);
  const previous = firstValue(check, [
    "previous", "before", "old", "previous_value", "old_value", "previous_text", "old_text",
  ]) ?? firstValue(data, ["previous", "before", "old", "previous_value", "old_value"]);
  const current = firstValue(check, [
    "current", "after", "new", "current_value", "new_value", "current_text", "new_text",
  ]) ?? firstValue(data, ["current", "after", "new", "current_value", "new_value"]);
  return comparePriceText(diff.before ?? previous, diff.after ?? current, options);
}
