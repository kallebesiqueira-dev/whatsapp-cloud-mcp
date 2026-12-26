<div align="center">

# whatsapp-cloud-mcp

**Give your AI agent a real WhatsApp Business number, on the official Cloud API.**

An [MCP](https://modelcontextprotocol.io) server that lets Claude, Cursor, VS Code and any MCP-compatible agent send templates, media, buttons and list menus, read replies and manage templates. It uses no WhatsApp Web hacks, so your number isn't at risk of a ban.

[![CI](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-server-6f42c1)
![WhatsApp Cloud API](https://img.shields.io/badge/WhatsApp-Cloud%20API-25D366?logo=whatsapp&logoColor=white)

<img src="docs/assets/demo.gif" alt="Demo: an AI agent sends a WhatsApp reminder template, reads the reply and offers new slots with a list menu" width="900">

<sub>▶️ <a href="docs/assets/demo.mp4">Watch the demo in HD (MP4)</a> · 🇧🇷 <a href="README.pt-BR.md">Leia em português</a></sub>

</div>

---

## Contents

- [Why this one](#why-this-one)
- [How it works](#how-it-works)
- [Tools](#tools)
- [Quick start](#quick-start)
- [Receiving messages (webhook)](#receiving-messages-webhook)
- [Configuration](#configuration)
- [The 24-hour rule](#the-24-hour-rule)
- [Architecture](#architecture)
- [Example prompts](#example-prompts)
- [FAQ](#faq)
- [Roadmap](#roadmap)
- [Contributing](#contributing)

## Why this one

| | whatsapp-cloud-mcp | WhatsApp Web bots |
|---|---|---|
| API | ✅ Official Meta Cloud API | ❌ Reverse-engineered web session |
| Ban risk | ✅ None from the integration itself | ⚠️ High |
| Templates, buttons, lists | ✅ | Partial |
| Delivery and read receipts | ✅ Via signed webhook | Partial |
| Safe for agents | ✅ Allowlist, rate cap, dry run | ❌ |
| Runs on | `npx`, no server needed | A phone or headless browser kept online |

- **Built for agents.** Tool descriptions teach the model the 24h rule, and errors come back with plain-English fixes (`131047 → use a template`).
- **Guardrails by default:**
  - a recipient allowlist;
  - a 20 messages/minute cap;
  - dry-run mode;
  - signature verification on every webhook.

  A looping agent can't spam your contacts or burn your quality rating.
- **Two-way.** An optional inbox receives messages and statuses, so the agent knows who replied and whether it may still answer freely.
- **Small and auditable.** About 1k lines of strict TypeScript, two runtime dependencies (`@modelcontextprotocol/sdk`, `zod`), unit-tested and CI on Node 20/22.

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant A as AI agent<br/>(MCP client)
    participant M as whatsapp-cloud-mcp
    participant G as Meta Graph API
    participant C as Customer's WhatsApp

    U->>A: "Send Ana the reminder for tomorrow 2pm"
    A->>M: list_templates(status: APPROVED)
    M->>G: GET /{waba}/message_templates
    G-->>M: appointment_reminder (2 params)
    A->>M: send_template(to, name, body_params)
    M->>M: allowlist + rate limit check
    M->>G: POST /{phone_id}/messages
    G-->>M: wamid.HBgM…
    G->>C: Template delivered
    C-->>G: "Can we do another day?"
    G->>M: Webhook POST (X-Hub-Signature-256)
    M->>M: verify signature → inbox
    A->>M: get_messages(from)
    M-->>A: 1 new · 24h window open
    A->>M: send_list(Fri 10:00 / Fri 16:00 / Sat 09:00)
    M->>G: POST /{phone_id}/messages
    G->>C: Interactive list
```

## Tools

| Tool | What it does | Window |
|---|---|---|
| `send_template` | Approved template; the only way to start a conversation | Any time |
| `send_text` | Free-form text, link preview, reply-to | 24h |
| `send_media` | Image, video, audio, document or sticker by link or `media_id` | 24h |
| `send_buttons` | Up to 3 quick-reply buttons | 24h |
| `send_list` | Menu with up to 10 options in sections | 24h |
| `send_location` | Map pin | 24h |
| `send_reaction` | Emoji reaction to a message | 24h |
| `mark_as_read` | Blue ticks plus an optional typing indicator | n/a |
| `list_templates` | Templates with status, language, body and parameter count | n/a |
| `create_template` / `delete_template` | Submit or remove templates | n/a |
| `upload_media` / `get_media` | Upload from a URL; fetch the download URL of received media | n/a |
| `get_phone_info` | Number, verified name, quality rating, messaging tier | n/a |
| `list_conversations` | Who wrote recently | inbox |
| `get_messages` | Incoming messages and whether the 24h window is open | inbox |
| `get_message_status` | Sent, delivered, read and failed history | inbox |

## Quick start

### 1. Get Cloud API credentials (5 minutes)

1. Go to [Meta for Developers](https://developers.facebook.com/apps), create an app of type **Business** and add the **WhatsApp** product.
2. Under **WhatsApp > API Setup**, copy the **Phone number ID** and the **WhatsApp Business Account ID**, then generate an **access token**.
3. For production, create a **System User** in Business Settings and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.

> Meta gives every app a free test number that can message up to 5 verified recipients, which is perfect for trying this out.

### 2. Add it to your client

<details open>
<summary><b>Claude Desktop</b>: <code>claude_desktop_config.json</code></summary>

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
</details>

<details>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add whatsapp \
  -e WHATSAPP_ACCESS_TOKEN=EAAG... \
  -e WHATSAPP_PHONE_NUMBER_ID=1234567890 \
  -e WHATSAPP_BUSINESS_ACCOUNT_ID=9876543210 \
  -- npx -y github:kallebesiqueira-dev/whatsapp-cloud-mcp
```
</details>

<details>
<summary><b>Cursor</b>: <code>~/.cursor/mcp.json</code></summary>

Use the same JSON as Claude Desktop.
</details>

<details>
<summary><b>VS Code</b>: <code>.vscode/mcp.json</code></summary>

```json
{
  "servers": {
    "whatsapp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": { "WHATSAPP_ACCESS_TOKEN": "EAAG...", "WHATSAPP_PHONE_NUMBER_ID": "1234567890" }
    }
  }
}
```
</details>

> 💡 Start with `"WHATSAPP_DRY_RUN": "true"`. Every send tool then returns the exact JSON it *would* post, and nothing leaves your machine.

### 3. Try it

> *"Check my WhatsApp number's quality rating and list my approved templates."*

## Receiving messages (webhook)

The inbox is optional. Turn it on to let the agent read replies and delivery statuses.

```bash
WHATSAPP_WEBHOOK_PORT=8787
WHATSAPP_APP_SECRET=...           # App settings > Basic > App secret
WHATSAPP_WEBHOOK_VERIFY_TOKEN=... # any string you choose
WHATSAPP_INBOX_FILE=./inbox.jsonl # optional persistence
```

Expose the port and register it with Meta:

```bash
cloudflared tunnel --url http://127.0.0.1:8787   # or: ngrok http 8787
```

Then go to **WhatsApp > Configuration > Webhook**, set the callback to `https://<tunnel>/webhook`, enter your verify token and subscribe to **messages**.

```mermaid
flowchart LR
    Meta[(Meta Cloud API)] -- "GET ?hub.challenge" --> V{verify token<br/>matches?}
    V -- yes --> OK[200 challenge]
    V -- no --> F[403]
    Meta -- "POST + X-Hub-Signature-256" --> S{HMAC-SHA256<br/>valid?}
    S -- no --> R[401 rejected]
    S -- yes --> P[parse events] --> D{already seen?}
    D -- yes --> X[drop retry]
    D -- no --> I[(Inbox<br/>memory + JSONL)]
    I --> T1[get_messages]
    I --> T2[list_conversations]
    I --> T3[get_message_status]
```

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
| `WHATSAPP_WEBHOOK_PORT` | | | Enable the inbox webhook on this port |
| `WHATSAPP_WEBHOOK_HOST` | | `127.0.0.1` | Bind address |
| `WHATSAPP_WEBHOOK_PATH` | | `/webhook` | Callback path |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | with webhook | | Token typed in the Meta dashboard |
| `WHATSAPP_APP_SECRET` | with webhook | | Verifies `X-Hub-Signature-256` |
| `WHATSAPP_INBOX_FILE` | | | Persist received events as JSON lines |

## The 24-hour rule

WhatsApp only allows **free-form** messages within **24 hours of the customer's last message**. Outside that window, or to start a conversation, the business must use an **approved template**. The server encodes this for the agent:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Closed
    Closed --> Open: customer sends a message
    Open --> Open: customer writes again (timer resets)
    Open --> Closed: 24h without customer messages
    Closed --> Closed: business sends send_template
    note right of Open
        send_text, send_media, send_buttons,
        send_list, send_location, send_reaction
    end note
    note left of Closed
        only send_template
        (free-form fails with 131047)
    end note
```

## Architecture

```mermaid
classDiagram
    direction LR
    class McpServer {
      +registerTool()
      +connect(StdioServerTransport)
    }
    class Tools {
      17 tools · zod schemas
      +windowNote()
      +fail() hints
    }
    class WhatsApp {
      +sendText() +sendTemplate()
      +sendMedia() +sendButtons()
      +sendList() +sendLocation()
      +sendReaction() +markAsRead()
      +listTemplates() +createTemplate()
      +uploadMediaFromUrl() +getMedia()
      +phoneInfo()
    }
    class SendGuard {
      -allowedRecipients
      -maxPerMinute
      +check(to) +record()
    }
    class Graph {
      +graph(path, init)
      GraphApiError · hintFor()
    }
    class WebhookServer {
      +verifySignature()
      +parseWebhook()
    }
    class Inbox {
      +add(events)
      +messages() +conversations()
      +status() +windowOpen()
    }
    class Config {
      loadConfig(env)
    }
    McpServer --> Tools
    Tools --> WhatsApp
    Tools --> Inbox
    WhatsApp --> SendGuard
    WhatsApp --> Graph
    WebhookServer --> Inbox
    Config ..> WhatsApp
    Config ..> WebhookServer
```

```
src/
├── index.ts     # entry: stdio MCP server + optional webhook
├── tools.ts     # tool definitions (zod schemas, descriptions, error hints)
├── whatsapp.ts  # Cloud API client: messages, templates, media
├── graph.ts     # fetch wrapper, GraphApiError, human hints per error code
├── guard.ts     # allowlist + per-minute rate cap
├── webhook.ts   # signature check, payload parser, HTTP server
├── inbox.ts     # deduped event store, conversations, 24h window
├── config.ts    # env parsing
└── phone.ts     # E.164 normalization
```

## Example prompts

- *"Send the `appointment_reminder` template to +55 75 9xxxx-xxxx with Ana and tomorrow 2pm."*
- *"Who wrote to us today? Summarize each conversation."*
- *"Reply to Maria with a list of Friday slots: 10:00, 14:00 and 16:00."*
- *"Create a UTILITY template in pt_BR: 'Olá {{1}}, seu pedido {{2}} saiu para entrega.'"*
- *"Send our price list PDF from https://example.com/prices.pdf to the last 3 people who asked about prices."*
- *"Is my number's quality rating still green? What's my messaging tier?"*

## FAQ

<details>
<summary><b>Do I need a server?</b></summary>

Only to receive messages. Sending works straight from `npx` on your machine. For the inbox you need the webhook port reachable by Meta, through a tunnel or a small VPS.
</details>

<details>
<summary><b>Is it free?</b></summary>

The server is MIT-licensed. Meta charges per delivered template message by category and country. Replies inside the 24h window are free. See [Meta's pricing](https://developers.facebook.com/docs/whatsapp/pricing).
</details>

<details>
<summary><b>Can I use my personal WhatsApp number?</b></summary>

No. The Cloud API needs a number registered to a WhatsApp Business Account. A number already used in the WhatsApp app has to be migrated first.
</details>

<details>
<summary><b>Why does <code>send_text</code> fail with 131047?</b></summary>

More than 24 hours have passed since the customer's last message. Send an approved template instead. The error message tells the agent exactly that.
</details>

<details>
<summary><b>Where are my tokens stored?</b></summary>

Only in your MCP client's config or environment. The server never logs them, and all logs go to stderr so they can't leak into the MCP stream.
</details>

## Roadmap

- [ ] Publish to npm (`npx whatsapp-cloud-mcp`)
- [ ] Streamable HTTP transport for remote and hosted deployments
- [ ] WhatsApp Flows and product catalog messages
- [ ] Template carousels and media headers
- [ ] SQLite inbox and multi-number support
- [ ] Docker image

## Use responsibly

Only message people who opted in. WhatsApp monitors your number's quality, and spam reports lead to limits or bans. Keep the allowlist on while testing, and keep a human in the loop for anything sent at scale.

## Contributing

PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

```bash
npm install
npm test         # unit tests (no network)
npm run build
WHATSAPP_ACCESS_TOKEN=x WHATSAPP_PHONE_NUMBER_ID=1 WHATSAPP_DRY_RUN=1 \
  npx @modelcontextprotocol/inspector node dist/index.js
```

If this saves you time, a ⭐ helps others find it.

## License

[MIT](LICENSE) © [Kallebe Gallo](https://github.com/kallebesiqueira-dev)

<sub>WhatsApp is a trademark of Meta Platforms, Inc. This project is not affiliated with or endorsed by Meta.</sub>
