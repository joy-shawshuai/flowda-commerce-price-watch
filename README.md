# Flowda Commerce Price Watch Kit

一个可以直接放进 GitHub、也可以直接导入 n8n 的电商价格监控集成包。

它把 Flowda 的 Search + Watch 能力包装成一条完整链路：

```text
搜索商品
  -> 选择商品 URL
  -> 创建 Flowda Watch
  -> Flowda 按计划检查页面
  -> 接收签名 webhook
  -> 验签和去重
  -> 解析前后价格
  -> 判断涨跌和降价阈值
  -> Google Sheets 留痕
  -> 达到阈值才通知 Slack
```

这不是一个已经托管上线的 SaaS。Flowda 负责抓取、定时检查和变化 diff；本仓库负责把变化转成价格判断，并连接到 n8n、Sheets、Slack 或你自己的数据库。

## 适合先做什么

第一版建议先从**单个商品 URL + Amazon US + 价格选择器 + Slack 通知**开始。验证闭环后，再扩展 Walmart、更多站点、历史价格图表和多渠道通知。

不要一开始把“搜索结果第一个商品”当成生产选择。生产运行时建议在 `productUrl` 中明确填写商品页 URL；搜索只是帮助用户找到候选商品。

## 仓库内容

- `src/flowda-client.mjs`：零依赖 Node 客户端，覆盖 Search、Template 和 Watch 生命周期，并对 429/5xx 读取 `Retry-After`。
- `src/price-monitor.mjs`：价格解析、涨跌判断、降价金额和百分比阈值。
- `src/watch-webhook.mjs`：原始请求体 HMAC-SHA256 验签和事件去重接口。
- `examples/search-and-create-watch.mjs`：搜索商品并创建 Watch 的命令行示例。
- `n8n/flowda-search-create-watch.json`：n8n 中的搜索商品 -> 选择 URL -> 创建 Watch。
- `n8n/flowda-watch-webhook-to-sheets-slack.json`：n8n 中的 webhook -> 验签 -> 价格分析 -> Sheets -> Slack。
- `sql/schema.sql`：可选的 Postgres 事件表，包含价格字段。
- `tests/`：离线测试，不需要真实 API Key。

## 快速开始

```bash
cp .env.example .env
# 编辑 .env，至少填写 FLOWDA_API_KEY

node examples/search-and-create-watch.mjs \
  --query "wireless headphones" \
  --selector "span.a-price" \
  --product-url "https://www.amazon.com/dp/EXAMPLE" \
  --webhook-url "https://your-public-domain.example/webhooks/flowda-watch"
```

`--product-url` 是生产建议项。省略时，示例会使用搜索结果中找到的第一个 URL，只适合快速试跑。

首次为 webhook URL 注册 Watch 时，Flowda 会返回一次 `webhook_secret`。立即保存到 `FLOWDA_WATCH_WEBHOOK_SECRET`。后续读取任务通常不会再次返回这个 secret。

直接使用 JSON 配置创建 Watch：

```bash
node src/cli.mjs watch-config --file examples/watch-config.example.json
```

查看或手动检查 Watch：

```bash
node src/cli.mjs watch-list --status active
node src/cli.mjs watch-get --id YOUR_JOB_ID
node src/cli.mjs watch-check --id YOUR_JOB_ID
```

## 价格判断规则

Flowda Watch 只负责检测选定页面内容变化。价格能否解析，取决于你给 Watch 配置的 `selector` 是否只指向目标价格。

示例：

- Amazon：`span.a-price`
- 其他站点：使用该站点实际的价格 CSS/XPath 选择器

当前解析器支持常见的美元、欧元、英镑、人民币和日元文本格式，例如 `$1,299.99`、`EUR 1.234,50`、`¥7,999`。

Webhook 工作流默认使用：

```text
FLOWDA_MIN_DROP_PERCENT=5
FLOWDA_MIN_DROP_AMOUNT=0
FLOWDA_NOTIFY_UNPARSED_CHANGES=false
```

只有同时满足以下条件才发 Slack：

1. Watch 明确报告页面发生变化；
2. 成功解析到前后两个价格；
3. 价格方向是下降；
4. 降幅百分比和降价金额都达到阈值。

所有新事件仍会写入 Google Sheets，字段包括 `before_price`、`after_price`、`change_percent`、`drop_percent`、`price_direction`、`price_alert` 和 `alert_reason`。价格无法解析时会记录 `price_available=false`；如确实需要提醒，可将 `FLOWDA_NOTIFY_UNPARSED_CHANGES=true`。

## n8n 导入

### 1. 创建 Watch

导入 `n8n/flowda-search-create-watch.json`。

运行前：

1. 在 n8n 运行环境配置 `FLOWDA_API_KEY`。
2. 打开 `Inputs` 节点。
3. 将 `productUrl` 填成明确的商品 URL；留空才会使用搜索结果第一个 URL。
4. 将 `watchWebhookUrl` 填成第二个工作流的生产 webhook URL。
5. 将 `selector` 改成目标站点的价格选择器。

### 2. 接收并处理变化

导入 `n8n/flowda-watch-webhook-to-sheets-slack.json`。

运行前：

1. 配置 `FLOWDA_WATCH_WEBHOOK_SECRET`。
2. 配置 `FLOWDA_MIN_DROP_PERCENT` 和 `FLOWDA_MIN_DROP_AMOUNT`。
3. 如需把未解析的页面变化也发 Slack，设置 `FLOWDA_NOTIFY_UNPARSED_CHANGES=true`。
4. 配置 `SLACK_WEBHOOK_URL`。
5. 连接 Google Sheets 凭据，并把占位的 spreadsheet ID 替换成真实 ID。
6. 保留 Webhook 节点的 Raw Body 选项，否则无法验签。
7. 只在 webhook URL 可被公网 HTTPS 访问后，再启用 Flowda Watch。

这个可导入示例使用 n8n workflow static data 做轻量去重，适合单实例试跑。多实例或高并发生产部署，应把 `X-Flowda-Event-Id` 写入 Postgres、Redis 或其他共享存储，并使用 `sql/schema.sql` 中的结构保存事件。

## Webhook 安全

接收端必须在解析 JSON 前使用原始请求体验签：

```text
X-Watch-Signature: t=<unix_seconds>,v1=<lowercase_hex>
HMAC-SHA256(secret, timestamp + "." + raw_request_body)
```

验证逻辑还会：

1. 拒绝超出时间窗口的签名，默认 5 分钟；
2. 使用常量时间比较摘要；
3. 检查事件名是否为 `watch.change_detected`；
4. 要求 `X-Flowda-Event-Id`；
5. 对重复事件只处理一次。

不要先把 JSON 解析后重新序列化再验签，因为原始字节属于签名内容。

## 客户端 API

`src/flowda-client.mjs` 覆盖：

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

## 本地验证

```bash
npm test
npm run check
```

测试不调用真实 Flowda API，也不代表真实站点的选择器或 n8n 凭据已经验证成功。发布前仍需用你自己的 Flowda API Key、真实商品 URL、真实价格选择器和 n8n 实例跑一遍端到端流程。

## License

MIT
