import fs from "node:fs";
import { FlowdaClient, readDotEnv } from "./flowda-client.mjs";

const dotenv = readDotEnv(new URL("../.env", import.meta.url));
const env = (name) => process.env[name] || dotenv[name];

function usage() {
  console.log(`Usage:
  node src/cli.mjs search --template amazon_search --query "wireless headphones"
  node src/cli.mjs watch-create --url "https://www.example.com/product" --selector ".price"
  node src/cli.mjs watch-list [--status active] [--limit 50]
  node src/cli.mjs watch-get --id <job_id>
  node src/cli.mjs watch-check --id <job_id>

Common options:
  --api-key <key>          optional; FLOWDA_API_KEY is preferred
  --base-url <url>         optional; defaults to https://openapi.flowda.ai`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") args.help = true;
    else if (value.startsWith("--")) args[value.slice(2)] = argv[++index];
    else args._.push(value);
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args._[0]) {
  usage();
  process.exit(args.help ? 0 : 1);
}

const command = args._[0];
const client = new FlowdaClient({ apiKey: args["api-key"], baseUrl: args["base-url"] });

function output(value) {
  console.log(JSON.stringify(value, null, 2));
}

try {
  if (command === "search") {
    if (!args.template || !args.query) throw new Error("--template and --query are required");
    output(await client.template(args.template, {
      query: args.query,
      ...(args.pages ? { pages: Number(args.pages) } : {}),
      ...(args.zipcode ? { zipcode: args.zipcode } : {}),
    }));
  } else if (command === "watch-create") {
    if (!args.url || !args.selector) throw new Error("--url and --selector are required");
    const config = {
      url: args.url,
      schedule: args.cron
        ? { cron: args.cron }
        : { interval_seconds: Number(args["interval-seconds"] ?? 3600) },
      timezone: args.timezone ?? "UTC",
      country: args.country ?? "US",
      selector: args.selector,
      selector_type: args["selector-type"] ?? "css",
      diff_modes: [args["diff-mode"] ?? "text"],
      retention_days: Number(args["retention-days"] ?? 30),
      ...(args["webhook-url"] || env("FLOWDA_WATCH_WEBHOOK_URL")
        ? { webhook_url: args["webhook-url"] || env("FLOWDA_WATCH_WEBHOOK_URL") }
        : {}),
    };
    output(await client.createWatchJob(config));
  } else if (command === "watch-list") {
    output(await client.listWatchJobs({
      status: args.status,
      url: args.url,
      limit: args.limit ? Number(args.limit) : undefined,
      cursor: args.cursor,
    }));
  } else if (command === "watch-get") {
    if (!args.id) throw new Error("--id is required");
    output(await client.getWatchJob(args.id));
  } else if (command === "watch-check") {
    if (!args.id) throw new Error("--id is required");
    output(await client.checkWatchJob(args.id));
  } else if (command === "watch-config") {
    if (!args.file) throw new Error("--file is required");
    output(await client.createWatchJob(JSON.parse(fs.readFileSync(args.file, "utf8"))));
  } else {
    throw new Error(`Unknown command: ${command}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
