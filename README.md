# Flowda Commerce Price Watch Kit

An open-source starter repo for the complete ecommerce monitoring loop:

```text
Search a product
  -> select a product URL
  -> create a Flowda Watch job
  -> Flowda checks the page on a schedule
  -> receive watch.change_detected
  -> verify HMAC + deduplicate
  -> write to Sheets/Postgres or notify Slack
```

This repo is intentionally a small integration kit, not a replacement for Flowda. Flowda owns the page fetch, schedule, check history, and change detection. Your app or n8n owns the business action after a signed event arrives.

## What is included

- `src/flowda-client.mjs`: zero-dependency Node client for Search, Templates, and the complete Watch lifecycle.
- `src/watch-webhook.mjs`: raw-body HMAC-SHA256 verification and an event-id store interface.
- `examples/search-and-create-watch.mjs`: one command that searches Amazon or Walmart and creates a Watch job.
- `examples/verify-webhook.mjs`: offline verification example for a saved raw request body.
- `n8n/flowda-search-create-watch.json`: Search -> choose URL -> create Watch.
- `n8n/flowda-watch-webhook-to-sheets-slack.json`: signed Flowda webhook -> dedupe -> Google Sheets + Slack.
- `sql/schema.sql`: optional Postgres table for durable event storage.
- `tests/`: offline signature and idempotency tests.

## Requirements

- Node.js 18 or newer
- A Flowda API key with the scopes required by your account. Search/templates need the relevant search or extract access; Watch needs the `watch` scope.
- A public HTTPS endpoint for the webhook. `localhost` is not a valid Flowda webhook target.

No npm dependency is required. The client uses the built-in `fetch`, and the tests use Node's built-in test runner.

## Quick start

```bash
cp .env.example .env
# Edit .env and set FLOWDA_API_KEY.

node examples/search-and-create-watch.mjs \
  --query "wireless headphones" \
  --selector "span.a-price" \
  --webhook-url "https://your-public-domain.example/webhooks/flowda-watch"
```

The command first calls the ecommerce template, selects the first result URL unless `--product-url` is supplied, and then calls `POST /v1/watch/jobs`. The Watch URL is a separate step from product search: the page URL you monitor must be a public product page.

When a webhook URL is registered for the first time, Flowda returns a `webhook_secret` once. Store it immediately in `FLOWDA_WATCH_WEBHOOK_SECRET`. It is not returned by later reads of the job.

To create a Watch directly from a JSON file:

```bash
node src/cli.mjs watch-config --file examples/watch-config.example.json
```

To list or inspect jobs:

```bash
node src/cli.mjs watch-list --status active
node src/cli.mjs watch-get --id YOUR_JOB_ID
node src/cli.mjs watch-check --id YOUR_JOB_ID
```

## Price monitoring rules

Watch detects a change in the selected page content. It does not promise to understand every page's price as a numeric field. For price monitoring, point `selector` at the price node, for example `span.a-price` or a site-specific CSS/XPath selector. If a site renders several prices, choose a selector that isolates the one you need.

The first successful check establishes the baseline. A webhook is sent only when a later check detects a change. The event diff may identify the changed selector and include a unified diff; the receiver can apply its own numeric price parser and threshold rules.

## Webhook security

The receiver must verify the raw request body before parsing JSON:

```text
X-Watch-Signature: t=<unix_seconds>,v1=<lowercase_hex>
HMAC-SHA256(secret, timestamp + "." + raw_request_body)
```

The verifier in `src/watch-webhook.mjs` also:

1. Rejects timestamps outside the configured tolerance, 5 minutes by default.
2. Uses constant-time digest comparison.
3. Checks `X-Flowda-Event` against `watch.change_detected`.
4. Requires `X-Flowda-Event-Id`.
5. Leaves event-id persistence behind a small `claim(eventId)` interface so it can be backed by Redis, Postgres, or another durable store.

Do not verify a re-serialized JSON object. The raw bytes are part of the signature.

## n8n

### 1. Search and create a Watch

Import `n8n/flowda-search-create-watch.json`.

Before running it:

1. Set the `FLOWDA_API_KEY` environment variable in n8n.
2. Edit the `Inputs` node.
3. Set `productUrl` to a specific product URL for deterministic behavior, or leave it blank to use the first URL returned by the search.
4. Set `watchWebhookUrl` to the production Webhook URL from the second workflow.
5. Set a site-appropriate price selector.

The workflow checks both `code == 0` and `data.success == true` before creating a job.

### 2. Receive, verify and route a change

Import `n8n/flowda-watch-webhook-to-sheets-slack.json`.

Before activating it:

1. Set `FLOWDA_WATCH_WEBHOOK_SECRET` in n8n.
2. Set `SLACK_WEBHOOK_URL` if Slack is enabled.
3. Connect a Google Sheets credential and choose the destination spreadsheet.
4. Make sure the Webhook node's Raw Body option remains enabled.
5. Copy the production webhook URL into the Watch creation workflow.

The workflow acknowledges the request after verification, then drops duplicate `X-Flowda-Event-Id` values using workflow static data. For production multi-instance n8n, replace that static-data step with the Postgres schema in `sql/schema.sql` or another shared store.

## API methods covered

The client wraps:

- `POST /v1/search`
- `POST /v1/template`
- `POST /v1/watch/jobs`
- `GET /v1/watch/jobs`
- `GET /v1/watch/jobs/:id`
- `PATCH /v1/watch/jobs/:id`
- `POST /v1/watch/jobs/:id/pause`
- `POST /v1/watch/jobs/:id/resume`
- `DELETE /v1/watch/jobs/:id`
- `POST /v1/watch/jobs/:id/check`
- `GET /v1/watch/jobs/:id/checks`
- `GET /v1/watch/jobs/:id/checks/:check_id`

## Tests

```bash
npm test
npm run check
```

All tests are offline. The signature test uses Flowda's published known vector. No API key, webhook secret, `.env`, SQLite file, CSV, or runtime result is included in this repository.

## License

MIT
