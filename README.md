# whatsapp-cloud-mcp

**Give Claude, Cursor and any MCP-compatible AI agent a real WhatsApp number.**

An [MCP](https://modelcontextprotocol.io) server for the **official WhatsApp Business Cloud API** (Meta). Your agent can send messages, templates, media, buttons and list menus, read incoming messages, and manage templates. It uses no unofficial WhatsApp Web automation, so your number isn't at risk of a ban.

[![CI](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

🇧🇷 [Leia em português](README.pt-BR.md)

```
You: "Send Ana the appointment reminder template for tomorrow at 2pm"
Claude → list_templates → send_template(to: +5575..., name: "reminder", body_params: ["Ana", "tomorrow 2pm"])
✅ Sent (wamid.HBgM...)
```

## Why this one

- **Official API only.** It uses Meta's WhatsApp Cloud API, not a QR-code session hack.
- **Built for agents.** Tool descriptions teach the model the 24-hour window rule, errors come back with plain-English hints (e.g. *"131047: use a template"*), and the inbox tells the agent whether it may still reply freely.
- **Guardrails included:**
  - a recipient allowlist;
  - a per-minute send cap;
  - dry-run mode;
  - webhook signature verification.

  A looping agent can't spam your contacts or wreck your quality rating.
- **Two-way.** An optional built-in webhook receives messages and delivery statuses, so the agent can read replies and react.
- **Zero infrastructure.** Run it with `npx`. Received messages can be persisted to a JSON-lines file.

## Tools

| Tool | What it does |
|---|---|
| `send_text` | Free-form text (inside the 24h window), with link preview and reply-to |
| `send_template` | Approved template; the only way to start a conversation |
| `send_media` | Image, video, audio, document or sticker, by link or `media_id` |
| `send_buttons` | Up to 3 quick-reply buttons |
| `send_list` | Menu with up to 10 options (great for booking slots) |
| `send_location` | Map pin |
| `send_reaction` | Emoji reaction to a message |
| `mark_as_read` | Blue ticks plus an optional typing indicator |
| `list_templates` | Templates with status, language, body and parameter count |
| `create_template` / `delete_template` | Submit or remove templates |
| `upload_media` / `get_media` | Upload a file from a URL; get the download URL of received media |
| `get_phone_info` | Number, verified name, quality rating, messaging tier |
| `list_conversations` | Who wrote recently (needs webhook) |
| `get_messages` | Read incoming messages and see whether the 24h window is open (needs webhook) |
| `get_message_status` | Sent / delivered / read / failed history (needs webhook) |

## Quick start

### 1. Get your Cloud API credentials

In [Meta for Developers](https://developers.facebook.com/apps), create an app of type **Business** and add the **WhatsApp** product. Under **WhatsApp > API Setup** you'll find:

- **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
- **WhatsApp Business Account ID** → `WHATSAPP_BUSINESS_ACCOUNT_ID`
- **Access token** → `WHATSAPP_ACCESS_TOKEN`. The temporary token lasts 24h. For production, create a System User in Business Settings and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.

Meta gives you a free test number. You can message up to 5 verified recipients with it right away.

### 2. Add it to your MCP client

**Claude Desktop / Claude Code** (`claude_desktop_config.json` or `.mcp.json`):

```json
{
  "mcpServers": {
    "whatsapp": {
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": {
        "WHATSAPP_ACCESS_TOKEN": "EAAG...",
        "WHATSAPP_PHONE_NUMBER_ID": "1234567890",
        "WHATSAPP_BUSINESS_ACCOUNT_ID": "9876543210",
        "WHATSAPP_ALLOWED_RECIPIENTS": "+5575999990000"
      }
    }
  }
}
```

Claude Code one-liner:

```bash
claude mcp add whatsapp -e WHATSAPP_ACCESS_TOKEN=EAAG... -e WHATSAPP_PHONE_NUMBER_ID=123 -e WHATSAPP_BUSINESS_ACCOUNT_ID=456 -- npx -y github:kallebesiqueira-dev/whatsapp-cloud-mcp
```

**Cursor** uses the same JSON in `~/.cursor/mcp.json`.

Start with `WHATSAPP_DRY_RUN=true` to see the exact payloads without sending anything.

### 3. (Optional) Receive messages

Set `WHATSAPP_WEBHOOK_PORT`, `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, then expose the port with a tunnel:

```bash
cloudflared tunnel --url http://127.0.0.1:8787
# or: ngrok http 8787
```

In **WhatsApp > Configuration > Webhook**, set the callback URL to `https://<your-tunnel>/webhook`, use your verify token, and subscribe to `messages`. Unsigned or forged POSTs are rejected.

## Configuration

| Variable | Required | Default | Description |
|---|---|---|---|
| `WHATSAPP_ACCESS_TOKEN` | ✅ | | Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | ✅ | | Sender phone number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | for templates | | WABA ID |
| `WHATSAPP_GRAPH_VERSION` | | `v23.0` | Graph API version |
| `WHATSAPP_ALLOWED_RECIPIENTS` | | (any) | Comma-separated numbers the agent may message |
| `WHATSAPP_MAX_PER_MINUTE` | | `20` | Send cap per minute (`0` = off) |
| `WHATSAPP_DRY_RUN` | | `false` | Validate and return payloads without sending |
| `WHATSAPP_WEBHOOK_PORT` | | | Enable the webhook/inbox on this port |
| `WHATSAPP_WEBHOOK_HOST` | | `127.0.0.1` | Bind address |
| `WHATSAPP_WEBHOOK_PATH` | | `/webhook` | Callback path |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | with webhook | | Token you type in the Meta dashboard |
| `WHATSAPP_APP_SECRET` | with webhook | | App secret, used to verify `X-Hub-Signature-256` |
| `WHATSAPP_INBOX_FILE` | | | Persist received events to this JSON-lines file |

## The 24-hour rule (read this once)

WhatsApp only lets businesses send **free-form** messages (text, media, buttons, lists) within **24 hours of the customer's last message**. Outside that window, or to start a conversation, you must use an **approved template**. The server tells the agent this in every relevant tool. With the webhook on, `get_messages` reports whether the window is open.

## Use responsibly

Only message people who opted in to hear from you. WhatsApp tracks your number's quality, and spam reports get it limited or banned. Keep the allowlist on while you test, and keep humans in the loop for anything sent at scale.

## Development

```bash
npm install
npm test        # unit tests (no network)
npm run build   # compile to dist/
WHATSAPP_ACCESS_TOKEN=x WHATSAPP_PHONE_NUMBER_ID=1 WHATSAPP_DRY_RUN=1 npx @modelcontextprotocol/inspector node dist/index.js
```

Issues and PRs are welcome, especially new message types (flows, catalogs, carousels) and client setup guides.

## License

MIT © [Kallebe Gallo](https://github.com/kallebesiqueira-dev)
