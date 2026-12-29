# Configuration

All settings are environment variables.

## Required

| Variable | Description |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | Cloud API access token (a System User token for production) |
| `WHATSAPP_PHONE_NUMBER_ID` | Id of the sending phone number (not the phone number itself) |

## WhatsApp

| Variable | Default | Description |
|---|---|---|
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | | WABA id. Needed for template tools and template validation |
| `WHATSAPP_GRAPH_VERSION` | `v27.0` | Graph API version |

## Guardrails

| Variable | Default | Description |
|---|---|---|
| `WHATSAPP_ALLOWED_RECIPIENTS` | any number | Comma-separated numbers the agent may message |
| `WHATSAPP_MAX_PER_MINUTE` | `20` | Sends per minute (`0` = off) |
| `WHATSAPP_DRY_RUN` | `false` | Validate and return payloads without sending |
| `WHATSAPP_DEMO` | `false` | Same as `--demo`: simulated contacts, real account ignored |
| `WHATSAPP_DEDUPE_SECONDS` | `60` | Identical sends within this window go out once (`0` = off) |
| `WHATSAPP_VALIDATE_TEMPLATES` | `true` | Check template name, language, status and values before sending |
| `WHATSAPP_OPTOUT_KEYWORDS` | | Extra opt-out words, comma-separated, matched against the whole message |
| `WHATSAPP_IDEMPOTENCY_HOURS` | `24` | How long a caller `idempotency_key` is remembered |
| `WHATSAPP_UNCERTAIN_MINUTES` | `15` | After a timeout or 5xx, how long an identical resend is blocked unless `confirm_resend` is set (`0` = off) |

## Webhook and storage

| Variable | Default | Description |
|---|---|---|
| `WHATSAPP_WEBHOOK_PORT` | | Turns on the webhook server in stdio mode, on this port |
| `WHATSAPP_WEBHOOK_HOST` | `127.0.0.1` | Bind address for the webhook server |
| `WHATSAPP_WEBHOOK_PATH` | `/webhook` | Callback path |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | | Token you type in the Meta dashboard |
| `WHATSAPP_APP_SECRET` | | App secret used to verify `X-Hub-Signature-256`. Required for the webhook |
| `WHATSAPP_INBOX_FILE` | memory only | Received messages and statuses, as JSON lines |
| `WHATSAPP_INBOX_DAYS` | `0` | Forget received messages after this many days (`0` = keep the latest 5,000 events) |
| `WHATSAPP_OPTOUT_FILE` | memory only | Opt-out list, as JSON lines. **Set this in production** |
| `WHATSAPP_AUDIT_FILE` | off | Append-only audit log, as JSON lines, without message bodies |
| `WHATSAPP_IDEMPOTENCY_FILE` | memory only | Caller idempotency keys and uncertain sends, as JSON lines. **Set this in production** |

## Transport

| Variable | Default | Description |
|---|---|---|
| `MCP_TRANSPORT` | `stdio` | `stdio` or `http` (Streamable HTTP) |
| `MCP_HTTP_PORT` | `3000` | HTTP port. In HTTP mode the webhook is served on this port too |
| `MCP_HTTP_HOST` | `127.0.0.1` | HTTP bind address |
| `MCP_HTTP_PATH` | `/mcp` | MCP endpoint path |
| `MCP_HTTP_AUTH_TOKEN` | | Bearer token clients must send. Required in HTTP mode |

## Example `.env`

```bash
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_PHONE_NUMBER_ID=1234567890
WHATSAPP_BUSINESS_ACCOUNT_ID=9876543210
WHATSAPP_MAX_PER_MINUTE=10
WHATSAPP_APP_SECRET=...
WHATSAPP_WEBHOOK_VERIFY_TOKEN=...
WHATSAPP_INBOX_FILE=./data/inbox.jsonl
WHATSAPP_OPTOUT_FILE=./data/optout.jsonl
WHATSAPP_AUDIT_FILE=./data/audit.jsonl
WHATSAPP_IDEMPOTENCY_FILE=./data/idempotency.jsonl
MCP_TRANSPORT=http
MCP_HTTP_AUTH_TOKEN=change-me-to-64-random-hex-chars
```
