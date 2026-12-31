import {
  MemoryEventStore,
  claimEvent,
  verifyWatchWebhook,
} from "../src/watch-webhook.mjs";
import { readDotEnv } from "../src/flowda-client.mjs";

const dotenv = readDotEnv(new URL("../.env", import.meta.url));
const env = (name) => process.env[name] || dotenv[name];

function usage() {
  console.log(`Usage:
  FLOWDA_WATCH_WEBHOOK_SECRET=... node examples/verify-webhook.mjs \\
    --body-file ./event.json \\
    --signature 't=...,v1=...' \\
    --event-id 'job-or-event-id'

This example verifies a saved raw body. In a web server, pass the request
body bytes before JSON parsing.`);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") args.help = true;
    else if (value.startsWith("--")) args[value.slice(2)] = argv[++index];
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args["body-file"] || !args.signature || !args["event-id"]) {
  usage();
  process.exit(args.help ? 0 : 1);
}

const rawBody = await import("node:fs").then(({ default: fs }) => (
  fs.readFileSync(args["body-file"])
));
const verified = verifyWatchWebhook({
  rawBody,
  signature: args.signature,
  secret: env("FLOWDA_WATCH_WEBHOOK_SECRET"),
  eventHeader: args.event ?? "watch.change_detected",
  eventId: args["event-id"],
});
const events = new MemoryEventStore();
console.log(JSON.stringify({
  verified: true,
  event: verified.event,
  event_id: verified.eventId,
  first_delivery: claimEvent(events, verified.eventId),
}, null, 2));
