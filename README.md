<div align="center">

<img src="docs/assets/anim/header.svg" alt="whatsapp-cloud-mcp" width="900">

<img src="docs/assets/anim/typing-en.svg" alt="" width="760">

<sub>🇺🇸 <a href="README.md">English</a> · 🇧🇷 <a href="README.pt-BR.md">Português</a> · 🇮🇹 <a href="README.it.md">Italiano</a></sub>

**Give your AI agent a real WhatsApp Business number, on the official Cloud API.**

An [MCP](https://modelcontextprotocol.io) server that lets Claude, Cursor, VS Code and any MCP-compatible agent send templates, media, buttons and list menus, read replies and manage templates. It uses no WhatsApp Web hacks, so your number isn't at risk of a ban.

[![CI](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@kallebegallo/whatsapp-cloud-mcp?logo=npm&color=cb3837)](https://www.npmjs.com/package/@kallebegallo/whatsapp-cloud-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-server-6f42c1)
![WhatsApp Cloud API](https://img.shields.io/badge/WhatsApp-Cloud%20API-25D366?logo=whatsapp&logoColor=white)

<img src="docs/assets/demo.gif" alt="Demo: an AI agent sends a WhatsApp reminder template, reads the reply and offers new slots with a list menu" width="900">

<sub>▶️ <a href="docs/assets/demo.mp4">Watch the demo in HD (MP4)</a> · 📖 <a href="https://kallebesiqueira-dev.github.io/whatsapp-cloud-mcp/">Documentation</a></sub>

</div>

<p align="center"><img src="docs/assets/anim/divider.svg" width="900" alt=""></p>

## <img src="docs/assets/characters/contents.svg" height="64" align="absmiddle" alt=""> Contents

- [Try it in 30 seconds](#-try-it-in-30-seconds)
- [Why this one](#-why-this-one)
- [How it works](#-how-it-works)
- [Tools](#-tools)
- [Quick start](#-quick-start)
- [Receiving messages (webhook)](#-receiving-messages-webhook)
- [Remote mode & Docker](#-remote-mode--docker)
- [Production-grade by design](#-production-grade-by-design)
- [Resources & prompts](#-resources--prompts)
- [Configuration](#-configuration)
- [The 24-hour rule](#-the-24-hour-rule)
- [Architecture](#-architecture)
- [Example prompts](#-example-prompts)
- [FAQ](#-faq)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)

## <img src="docs/assets/characters/bolt.svg" height="64" align="absmiddle" alt=""> Try it in 30 seconds

No Meta account, no token, nothing leaves your machine:

```bash
claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo
```

Any other client: use `npx` with `["-y", "@kallebegallo/whatsapp-cloud-mcp", "--demo"]` and no `env`. Then ask:

> *"Check my WhatsApp inbox. Look at the photo Ana sent and answer her, then wait for her reply."*

| Demo contact | What it shows |
|---|---|
| **Ana** | Sent a photo the agent can look at |
| **Leo** | Hides his phone number behind a username |
| **Giulia** | Wrote 30 hours ago: free text fails, only a template works |
| **Marco** | Answers STOP to anything, and is blocked from then on |

The contacts are simulated, but the guardrails are the real ones.

## <img src="docs/assets/characters/why.svg" height="64" align="absmiddle" alt=""> Why this one

| | whatsapp-cloud-mcp | WhatsApp Web bots |
|---|---|---|
| API | ✅ Official Meta Cloud API | ❌ Reverse-engineered web session |
| Ban risk | ✅ None from the integration itself | ⚠️ High |
| Templates, buttons, lists | ✅ | Partial |
| Delivery and read receipts | ✅ Via signed webhook | Partial |
| Safe for agents | ✅ Allowlist, rate cap, dedupe, opt-out, dry run | ❌ |
| STOP / unsubscribe | ✅ Detected in 6 languages, auto-blocked | ❌ |
| Contacts who hide their number | ✅ Usernames and user ids (BSUID) | n/a |
| Try it without an account | ✅ `--demo` | ❌ |
| Runs on | `npx` (stdio), Docker or remote HTTP | A phone or headless browser kept online |

- **Built for agents.** Tool descriptions teach the model the 24h rule, and errors come back with plain-English fixes (`131047 → use a template`).
- **Guardrails by default:**
  - a recipient allowlist;
  - a 20 messages/minute cap;
  - idempotent sends (no double messages when the agent retries);
  - automatic STOP/PARAR/SAIR opt-out;
  - template validation before anything reaches Meta;
  - dry-run mode;
  - signature verification on every webhook.

  A looping agent can't spam your contacts or burn your quality rating.
- **Resilient.** Exponential backoff with jitter on 429, 5xx and throttling codes honors `Retry-After`, with 30s timeouts.
- **Auditable.** An append-only JSONL audit trail records every send, block and opt-out, without storing message bodies.
- **Agents can see and wait.** `view_media` lets the model look at the photo a customer sent, and `wait_for_reply` holds until the person answers, so a whole conversation fits in one request.
- **One person is one person.** WhatsApp reports many Brazilian numbers without the ninth digit, and people with a username without any number. Opt-outs, allowlist and the 24h window recognize them all, so a STOP always blocks the right contact.
- **Full MCP surface.** 22 tools with annotations and structured output, 3 resources and 3 prompts, over stdio or Streamable HTTP.
- **Two-way.** An optional inbox receives messages and statuses, so the agent knows who replied and whether it may still answer freely.
- **Small and tested.** Strict TypeScript with two runtime dependencies (`@modelcontextprotocol/sdk`, `zod`). 86 tests with coverage thresholds, CI on Node 20/22/24, CodeQL and a Docker smoke test.

## <img src="docs/assets/characters/how.svg" height="64" align="absmiddle" alt=""> How it works

<p align="center">
  <img src="docs/assets/architecture.gif" alt="Animated architecture: a request flows from you to the AI agent, through the guardrail pipeline (opt-out, allowlist, rate limit, template validation, idempotency, retry) to Meta and the customer, then back through the signed webhook; a STOP reply opts the number out and blocks further sends" width="960">
  <br><sub>▶️ <a href="docs/assets/architecture.mp4">Watch the architecture animation in HD (MP4)</a></sub>
</p>

<details>
<summary><b>Sequence diagram (UML)</b></summary>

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

</details>

## <img src="docs/assets/characters/tools.svg" height="64" align="absmiddle" alt=""> Tools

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
| `view_media` | Opens a received photo so the agent can look at it (text files too) | n/a |
| `upload_media` / `get_media` | Upload from a URL; fetch the download URL of received media | n/a |
| `get_phone_info` | Number, verified name, quality rating, messaging limit | n/a |
| `list_conversations` | Who wrote recently | inbox |
| `get_messages` | Incoming messages and whether the 24h window is open | inbox |
| `wait_for_reply` | Waits up to 50 s for the contact to write back | inbox |
| `get_message_status` | Sent, delivered, read and failed history | inbox |
| `list_opt_outs` / `add_opt_out` | Contacts who asked to stop; sends to them are blocked until they write START/VOLTAR | n/a |
| `server_status` | Active guardrails, dry-run, inbox and opt-out counts | n/a |

## <img src="docs/assets/characters/rocket.svg" height="64" align="absmiddle" alt=""> Quick start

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
      "args": ["-y", "@kallebegallo/whatsapp-cloud-mcp"],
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
  -- npx -y @kallebegallo/whatsapp-cloud-mcp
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
      "args": ["-y", "@kallebegallo/whatsapp-cloud-mcp"],
      "env": { "WHATSAPP_ACCESS_TOKEN": "EAAG...", "WHATSAPP_PHONE_NUMBER_ID": "1234567890" }
    }
  }
}
```
</details>

> 💡 Start with `"WHATSAPP_DRY_RUN": "true"`. Every send tool then returns the exact JSON it *would* post, and nothing leaves your machine.

### 3. Check the setup

```bash
npx -y @kallebegallo/whatsapp-cloud-mcp doctor
```

Run it with the same variables as your client. It checks the token and when it expires, the number's quality, templates, webhook subscription and files, and says how to fix what's wrong. It never sends a message or prints a secret.

```
✓ Token and phone number: +55 75 99999-0000 · My Studio
✓ Quality rating: GREEN · limit TIER_1K
! Token lifetime: expires in about 19 h. For production, use a System User token, which doesn't expire
✗ Meta delivers events: no app is subscribed to this WhatsApp account, so no message will arrive.
```

### 4. Try it

> *"Check my WhatsApp number's quality rating and list my approved templates."*

## <img src="docs/assets/characters/inbox.svg" height="64" align="absmiddle" alt=""> Receiving messages (webhook)

The inbox is optional. Turn it on to let the agent read replies and delivery statuses.

```bash
WHATSAPP_WEBHOOK_PORT=8787
WHATSAPP_APP_SECRET=...           # App settings > Basic > App secret
WHATSAPP_WEBHOOK_VERIFY_TOKEN=... # any string you choose
WHATSAPP_INBOX_FILE=./inbox.jsonl # optional persistence
WHATSAPP_OPTOUT_FILE=./optout.jsonl # remember who said STOP
```

Using Claude and Cursor at once? Give both the same port and files (absolute paths). One receives the webhook, the other reads the shared files and takes over when the first one closes.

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

## <img src="docs/assets/characters/remote.svg" height="64" align="absmiddle" alt=""> Remote mode & Docker

Run it once on a server and share it with every agent and teammate through **Streamable HTTP**. In this mode the webhook is served on the same port.

```bash
docker run -d -p 3000:3000 \
  -e WHATSAPP_ACCESS_TOKEN=EAAG... -e WHATSAPP_PHONE_NUMBER_ID=123 -e WHATSAPP_BUSINESS_ACCOUNT_ID=456 \
  -e MCP_HTTP_AUTH_TOKEN=$(openssl rand -hex 32) \
  -e WHATSAPP_APP_SECRET=... -e WHATSAPP_WEBHOOK_VERIFY_TOKEN=... \
  ghcr.io/kallebesiqueira-dev/whatsapp-cloud-mcp
```

| Endpoint | Purpose |
|---|---|
| `POST /mcp` | MCP (Streamable HTTP, stateless), `Authorization: Bearer <token>` |
| `GET/POST /webhook` | Meta webhook (verification + signed events) |
| `GET /healthz` | Liveness check for Docker or Kubernetes |

Client config for remote servers:

```json
{ "mcpServers": { "whatsapp": { "type": "http", "url": "https://mcp.example.com/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

## <img src="docs/assets/characters/shield.svg" height="64" align="absmiddle" alt=""> Production-grade by design

Every send goes through the same pipeline, so the rules hold no matter which tool the agent picks:

```mermaid
flowchart TD
    A[Tool call from agent] --> B[Identify the person<br/>number or user id]
    B --> K1{idempotency_key<br/>already used?}
    K1 -- "sent" --> Y0[Return first result · no second message]
    K1 -- "uncertain" --> X0[Refused until confirm_resend]
    K1 -- "new / none" --> U{Same message timed out<br/>in the last 15 min?}
    U -- yes --> X0
    U -- no --> C{Opted out?<br/>STOP / PARAR / SAIR}
    C -- yes --> X1[Blocked · audited]
    C -- no --> D{In allowlist?}
    D -- no --> X2[Blocked · audited]
    D -- yes --> E{Under per-minute cap?}
    E -- no --> X3[Rate limited]
    E -- yes --> F{Template?}
    F -- yes --> G{Exists · APPROVED ·<br/>right language · right param count?}
    G -- no --> X4[Clear error before hitting Meta]
    G -- yes --> H
    F -- no --> H{Dry run?}
    H -- yes --> Y1[Return payload · audited]
    H -- no --> I{Identical send in<br/>last 60s?}
    I -- yes --> Y2[Return first result · no double message]
    I -- no --> J[POST to Graph API]
    J -- "429 / throttled" --> K[Backoff + jitter,<br/>honor Retry-After] --> J
    J -- ok --> Y3[wamid · audited]
    J -- "timeout / 5xx" --> Y5["Delivery uncertain" · not retried ·<br/>identical resend blocked]
    J -- business error --> Y4[Error + human hint<br/>e.g. 131047 → use a template]
```

| Concern | How it's handled |
|---|---|
| Agent loops and spam | Allowlist, per-minute cap, idempotency window |
| Retries that double-send | Optional caller `idempotency_key` (sent at most once, survives restarts); after a timeout the same message is blocked until someone checks it didn't arrive (`confirm_resend`) |
| Consent | STOP keywords in EN/PT/ES/IT/DE/FR blocked automatically (typed text only; "Cancelar" stays a normal reply), plus `add_opt_out`. Only the contact can undo it, by writing START or VOLTAR; no tool can |
| Same person, different ids | Brazil with or without the ninth digit, Mexico's 1, Argentina's 9 and user ids (BSUID) count as one contact |
| Bad template calls | Validated against a 5-minute template cache before sending |
| Flaky network or throttling | Throttling retried up to 3 times with backoff, jitter and `Retry-After`; a send that timed out is never re-sent blindly, since it may already have been delivered |
| Forged webhooks | HMAC-SHA256 on the raw body, timing-safe compare, 1 MB limit |
| Duplicate webhook deliveries | Deduplicated in the inbox |
| Customer data on disk | Files readable only by your user (`0600`), optional retention with `WHATSAPP_INBOX_DAYS` |
| Several clients on one machine | They share inbox, opt-outs and idempotency keys through the same files |
| Compliance and debugging | JSONL audit trail without message bodies |
| Secrets | Never logged; stdout reserved for the MCP stream |
| Remote access | Bearer token with timing-safe compare; binds to `127.0.0.1` by default |
| Supply chain | Two runtime deps, Dependabot, CodeQL, npm provenance on release |

## <img src="docs/assets/characters/bolt.svg" height="64" align="absmiddle" alt=""> Resources & prompts

| Type | Name | What it gives the agent |
|---|---|---|
| Resource | `whatsapp://templates` | Approved templates with parameter counts |
| Resource | `whatsapp://phone` | Quality rating and messaging limit |
| Resource | `whatsapp://conversations` | Recent conversations from the inbox |
| Prompt | `reply_to_customer` | Reads the thread, picks free text or a template by the 24h window, asks before sending |
| Prompt | `appointment_reminder` | Sends a reminder template and handles rescheduling with a list menu |
| Prompt | `inbox_digest` | Summarizes today's conversations and who needs a reply first, without sending |

## <img src="docs/assets/characters/config.svg" height="64" align="absmiddle" alt=""> Configuration

| Variable | Required | Default | Description |
|---|---|---|---|
| `WHATSAPP_ACCESS_TOKEN` | ✅ | | Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | ✅ | | Sender phone number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | for templates | | WABA ID |
| `WHATSAPP_GRAPH_VERSION` | | `v27.0` | Graph API version |
| `WHATSAPP_ALLOWED_RECIPIENTS` | | (any) | Comma-separated numbers or user ids the agent may message |
| `WHATSAPP_MAX_PER_MINUTE` | | `20` | Send cap per minute (`0` = off) |
| `WHATSAPP_DRY_RUN` | | `false` | Validate and return payloads without sending |
| `WHATSAPP_DEMO` | | `false` | Same as `--demo`: simulated contacts, real account ignored |
| `WHATSAPP_WEBHOOK_PORT` | | | Enable the inbox webhook on this port |
| `WHATSAPP_WEBHOOK_HOST` | | `127.0.0.1` | Bind address |
| `WHATSAPP_WEBHOOK_PATH` | | `/webhook` | Callback path |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | with webhook | | Token typed in the Meta dashboard |
| `WHATSAPP_APP_SECRET` | with webhook | | Verifies `X-Hub-Signature-256` |
| `WHATSAPP_INBOX_FILE` | | | Persist received events as JSON lines |
| `WHATSAPP_INBOX_DAYS` | | `0` | Forget received messages after this many days (`0` = keep the latest 5,000 events) |
| `WHATSAPP_OPTOUT_FILE` | | | Persist the opt-out (STOP) list as JSON lines |
| `WHATSAPP_AUDIT_FILE` | | | Append-only audit log of every send/block |
| `WHATSAPP_DEDUPE_SECONDS` | | `60` | Identical sends in this window are sent once (`0` = off) |
| `WHATSAPP_IDEMPOTENCY_FILE` | | | Remember caller idempotency keys and uncertain sends across restarts (JSON lines) |
| `WHATSAPP_IDEMPOTENCY_HOURS` | | `24` | How long an `idempotency_key` is remembered |
| `WHATSAPP_UNCERTAIN_MINUTES` | | `15` | After a timeout/5xx, block an identical resend this long unless `confirm_resend` (`0` = off) |
| `WHATSAPP_OPTOUT_KEYWORDS` | | | Extra opt-out words, comma-separated, matched against the whole message (e.g. `chega,pode parar`) |
| `WHATSAPP_VALIDATE_TEMPLATES` | | `true` | Check template name, language, status and parameter count before sending |
| `MCP_TRANSPORT` | | `stdio` | `stdio` or `http` (Streamable HTTP) |
| `MCP_HTTP_PORT` / `MCP_HTTP_HOST` | | `3000` / `127.0.0.1` | HTTP listener |
| `MCP_HTTP_AUTH_TOKEN` | with http | | Bearer token clients must send |
| `MCP_HTTP_PATH` | | `/mcp` | MCP endpoint path |

## <img src="docs/assets/characters/clock.svg" height="64" align="absmiddle" alt=""> The 24-hour rule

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

**Outside the window the server doesn't switch to a template on its own.** It returns Meta's 131047 with a hint, and the agent (and the person approving) picks the template: which one, in which language, with which values, and whether a paid **marketing** template is appropriate is a business decision. With the webhook on, every free-form send to a contact whose window is closed also comes back with a warning. It isn't refused up front, because the inbox may have missed messages while the server was off.

**Who owns the idempotency key?** Both. The server fingerprints every message (SHA-256 of recipient, type and content, 60 s) so an agent repeating itself or firing two identical calls at once sends one message. On top of that, callers can pass their own `idempotency_key` (an order or task id): that message is sent at most once for 24 h, across retries and restarts. Details in the [guardrails guide](https://kallebesiqueira-dev.github.io/whatsapp-cloud-mcp/guide/guardrails#no-double-messages).

## <img src="docs/assets/characters/arch.svg" height="64" align="absmiddle" alt=""> Architecture

```mermaid
classDiagram
    direction LR
    class McpServer {
      +registerTool()
      +connect(StdioServerTransport)
    }
    class Tools {
      22 tools · zod schemas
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
      +identities()
    }
    class Config {
      loadConfig(env)
    }
    class SuppressionList {
      +has() +add() +remove()
      +list()
    }
    class AuditLog {
      +write(record)
    }
    class Resources {
      3 resources · 3 prompts
    }
    class JsonlFile {
      +append() +readNew()
      +rewrite()
    }
    class Demo {
      simulated Graph API
    }
    McpServer --> Resources
    Inbox --> JsonlFile
    SuppressionList --> JsonlFile
    AuditLog --> JsonlFile
    Demo ..> Graph : replaces fetch
    Demo --> Inbox : simulated replies
    WhatsApp --> AuditLog
    SendGuard --> SuppressionList
    WebhookServer ..> SuppressionList : STOP replies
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
├── index.ts     # entry: stdio or Streamable HTTP, webhook, graceful shutdown
├── demo.ts      # simulated WhatsApp for --demo
├── doctor.ts    # setup checkup
├── resources.ts # MCP resources and prompts
├── optout.ts    # STOP/START detection + suppression list
├── audit.ts     # append-only JSONL audit log
├── tools.ts     # tool definitions (zod schemas, descriptions, error hints)
├── whatsapp.ts  # Cloud API client: messages, templates, media
├── graph.ts     # fetch wrapper: retries, backoff, timeouts, error hints
├── guard.ts     # allowlist + per-minute rate cap
├── webhook.ts   # signature check, payload parser, HTTP server
├── inbox.ts     # deduped event store, conversations, 24h window
├── config.ts    # env parsing
├── jsonl.ts     # private, shareable JSON-lines files
└── phone.ts     # phone numbers, user ids, one key per person
```

## <img src="docs/assets/characters/chat.svg" height="64" align="absmiddle" alt=""> Example prompts

- *"Send the `appointment_reminder` template to +55 75 9xxxx-xxxx with Ana and tomorrow 2pm."*
- *"Who wrote to us today? Summarize each conversation."*
- *"Reply to Maria with a list of Friday slots: 10:00, 14:00 and 16:00."*
- *"Create a UTILITY template in pt_BR: 'Olá {{1}}, seu pedido {{2}} saiu para entrega.'"*
- *"Send our price list PDF from https://example.com/prices.pdf to the last 3 people who asked about prices."*
- *"Is my number's quality rating still green? What's my messaging limit?"*

## <img src="docs/assets/characters/faq.svg" height="64" align="absmiddle" alt=""> FAQ

<details>
<summary><b>Do I need a server?</b></summary>

Only to receive messages. Sending works straight from `npx` on your machine. For the inbox you need the webhook port reachable by Meta, through a tunnel or a small VPS.
</details>

<details>
<summary><b>Is it free?</b></summary>

The server is MIT-licensed. Meta charges per delivered message, by category and country. Since 1 October 2026 that includes free-form replies inside the 24h window, after the first 1,000 per number each month. See [Meta's pricing](https://developers.facebook.com/docs/whatsapp/pricing).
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

## <img src="docs/assets/characters/map.svg" height="64" align="absmiddle" alt=""> Roadmap

- [x] Streamable HTTP transport, Docker image and health check
- [x] Opt-out handling, idempotency, template validation, audit log
- [x] Published on npm and the official MCP Registry
- [x] Usernames (BSUID), demo mode, `doctor`, `view_media` and `wait_for_reply`
- [ ] Voice messages as text
- [ ] OAuth 2.1 for remote mode
- [ ] WhatsApp Flows and product catalog messages
- [ ] Template carousels and media headers
- [ ] SQLite inbox and multi-number support
- [ ] OpenTelemetry traces and metrics

## <img src="docs/assets/characters/responsibly.svg" height="64" align="absmiddle" alt=""> Use responsibly

Only message people who opted in. WhatsApp monitors your number's quality, and spam reports lead to limits or bans. Keep the allowlist on while testing, and keep a human in the loop for anything sent at scale.

## <img src="docs/assets/characters/contributing.svg" height="64" align="absmiddle" alt=""> Contributing

PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

```bash
npm install
npm test         # 86 tests, no network
npm run test:coverage
npm run build
WHATSAPP_ACCESS_TOKEN=x WHATSAPP_PHONE_NUMBER_ID=1 WHATSAPP_DRY_RUN=1 \
  npx @modelcontextprotocol/inspector node dist/index.js
```

If this saves you time, a ⭐ helps others find it.

## <img src="docs/assets/characters/license.svg" height="64" align="absmiddle" alt=""> License

[MIT](LICENSE) © [Kallebe Gallo](https://github.com/kallebesiqueira-dev)

<sub>WhatsApp is a trademark of Meta Platforms, Inc. This project is not affiliated with or endorsed by Meta.</sub>

<p align="center"><img src="docs/assets/anim/divider.svg" width="900" alt=""></p>
<p align="center"><img src="docs/assets/anim/footer.svg" width="900" alt=""></p>
