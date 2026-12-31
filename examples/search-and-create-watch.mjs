import { FlowdaClient, readDotEnv } from "../src/flowda-client.mjs";

const dotenv = readDotEnv(new URL("../.env", import.meta.url));
const env = (name) => process.env[name] || dotenv[name];

function usage() {
  console.log(`Usage:
  node examples/search-and-create-watch.mjs \\
    --query "wireless headphones" \\
    --selector "span.a-price" \\
    --webhook-url "https://your-public-domain.example/webhooks/flowda-watch"

Optional:
  --platform amazon|walmart  (default: amazon)
  --product-url <url>        use this URL instead of the first search result
  --pages <n>                search pages, default 1
  --interval-seconds <n>     default 3600
  --zipcode <zip>            optional US delivery ZIP
  --country <code>           default US
  --timezone <iana>          default UTC`);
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
if (args.help || !args.query || !args.selector) {
  usage();
  process.exit(args.help ? 0 : 1);
}

const platform = args.platform ?? "amazon";
const template = platform === "walmart" ? "walmart_search" : "amazon_search";
const client = new FlowdaClient();
const searchResponse = await client.template(template, {
  query: args.query,
  pages: Number(args.pages ?? 1),
  ...(args.zipcode ? { zipcode: args.zipcode } : {}),
});
const results = Array.isArray(searchResponse.data.outputs) ? searchResponse.data.outputs : [];
const firstResult = results.find((item) => item.url || item.product_url || item.link);
const productUrl = args["product-url"] || firstResult?.url || firstResult?.product_url || firstResult?.link;
if (!productUrl) {
  throw new Error("No product URL was found. Pass --product-url explicitly.");
}

const watchConfig = {
  url: productUrl,
  schedule: {
    interval_seconds: Number(args["interval-seconds"] ?? 3600),
  },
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

const watchResponse = await client.createWatchJob(watchConfig);
const created = watchResponse.data?.data?.job ?? watchResponse.data?.data;
console.log(JSON.stringify({
  search: {
    template,
    query: args.query,
    result_count: results.length,
    selected_url: productUrl,
  },
  watch: created,
  webhook_secret: watchResponse.data?.data?.webhook_secret ?? null,
}, null, 2));
if (watchResponse.data?.data?.webhook_secret) {
  console.error("Save webhook_secret now. Flowda only returns it when the webhook URL is registered for the first time.");
}
