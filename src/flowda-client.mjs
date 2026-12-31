import fs from "node:fs";

export class FlowdaError extends Error {
  constructor(message, { status, code, requestId, payload } = {}) {
    super(message);
    this.name = "FlowdaError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.payload = payload;
  }
}

export function readDotEnv(filePath) {
  const path = filePath instanceof URL ? filePath : String(filePath);
  if (!fs.existsSync(path)) return {};
  const values = {};
  for (const rawLine of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2 && (
      (value.startsWith("\"") && value.endsWith("\""))
      || (value.startsWith("'") && value.endsWith("'"))
    )) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export function retryAfterMs(value, {
  nowMs = Date.now(),
  maxMs = 60_000,
} = {}) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const text = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return Math.min(maxMs, Math.max(0, Math.ceil(Number(text) * 1000)));
  }
  const dateMs = Date.parse(text);
  if (!Number.isFinite(dateMs)) return null;
  return Math.min(maxMs, Math.max(0, dateMs - Number(nowMs)));
}

export class FlowdaClient {
  constructor({ apiKey, baseUrl, retries = 3, timeoutMs = 60000, dotenvPath } = {}) {
    const dotenv = readDotEnv(dotenvPath ?? new URL("../.env", import.meta.url));
    this.apiKey = apiKey || process.env.FLOWDA_API_KEY || dotenv.FLOWDA_API_KEY;
    this.baseUrl = (
      baseUrl
      || process.env.FLOWDA_BASE_URL
      || dotenv.FLOWDA_BASE_URL
      || "https://openapi.flowda.ai"
    ).replace(/\/+$/, "");
    this.retries = Math.max(1, Number(retries));
    this.timeoutMs = Number(timeoutMs);
    if (!this.apiKey) throw new FlowdaError("FLOWDA_API_KEY is not set");
  }

  async request(method, path, body) {
    let lastError;
    for (let attempt = 0; attempt < this.retries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let retryDelayMs = 250 * (2 ** attempt);
      try {
        const response = await fetch(`${this.baseUrl}${path}`, {
          method,
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${this.apiKey}`,
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const text = await response.text();
        let payload;
        try {
          payload = JSON.parse(text);
        } catch {
          throw new FlowdaError(`Flowda returned non-JSON HTTP response ${response.status}`, {
            status: response.status,
          });
        }
        if (!response.ok) {
          const error = new FlowdaError(`Flowda HTTP error ${response.status}`, {
            status: response.status,
            code: payload.code,
            requestId: payload.request_id,
            payload,
          });
          if (![408, 425, 429, 500, 502, 503, 504].includes(response.status)
            || attempt === this.retries - 1) {
            throw error;
          }
          const retryAfter = retryAfterMs(response.headers.get("retry-after"));
          if (retryAfter !== null) retryDelayMs = retryAfter;
          lastError = error;
        } else {
          return this.validateEnvelope(payload, response.status);
        }
      } catch (error) {
        lastError = error;
        const retryableTransport = error?.name === "AbortError" || error?.name === "TypeError";
        if (error instanceof FlowdaError && error.status && ![408, 425, 429, 500, 502, 503, 504].includes(error.status)) {
          throw error;
        }
        if (error instanceof FlowdaError && !error.status) throw error;
        if (!retryableTransport && !(error instanceof FlowdaError)) throw error;
        if (attempt === this.retries - 1) throw error;
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
    throw lastError || new FlowdaError("Flowda request failed");
  }

  validateEnvelope(payload, status) {
    const requestId = payload?.request_id;
    if (payload?.code !== 0) {
      throw new FlowdaError(`Flowda API error code ${payload?.code}`, {
        status,
        code: payload?.code,
        requestId,
        payload,
      });
    }
    if (payload?.data?.success !== true) {
      throw new FlowdaError("Flowda response data.success is not true", {
        status,
        code: payload?.code,
        requestId,
        payload,
      });
    }
    return payload;
  }

  search(params) {
    return this.request("POST", "/v1/search", params);
  }

  template(template, params) {
    return this.request("POST", "/v1/template", { template, params });
  }

  account() {
    return this.request("GET", "/v1/account");
  }

  createWatchJob(config) {
    return this.request("POST", "/v1/watch/jobs", config);
  }

  listWatchJobs(params = {}) {
    return this.request("GET", `/v1/watch/jobs${queryString(params)}`);
  }

  getWatchJob(jobId) {
    return this.request("GET", `/v1/watch/jobs/${encodeURIComponent(jobId)}`);
  }

  updateWatchJob(jobId, patch) {
    return this.request("PATCH", `/v1/watch/jobs/${encodeURIComponent(jobId)}`, patch);
  }

  pauseWatchJob(jobId) {
    return this.request("POST", `/v1/watch/jobs/${encodeURIComponent(jobId)}/pause`);
  }

  resumeWatchJob(jobId) {
    return this.request("POST", `/v1/watch/jobs/${encodeURIComponent(jobId)}/resume`);
  }

  deleteWatchJob(jobId) {
    return this.request("DELETE", `/v1/watch/jobs/${encodeURIComponent(jobId)}`);
  }

  checkWatchJob(jobId) {
    return this.request("POST", `/v1/watch/jobs/${encodeURIComponent(jobId)}/check`);
  }

  listWatchChecks(jobId, params = {}) {
    return this.request(
      "GET",
      `/v1/watch/jobs/${encodeURIComponent(jobId)}/checks${queryString(params)}`,
    );
  }

  getWatchCheck(jobId, checkId) {
    return this.request(
      "GET",
      `/v1/watch/jobs/${encodeURIComponent(jobId)}/checks/${encodeURIComponent(checkId)}`,
    );
  }
}
