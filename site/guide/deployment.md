# <img class="char" src="/char-remote.svg" alt=""> Deployment

There are three ways to run the server, from simplest to most shared.

| Mode | Who starts it | Good for |
|---|---|---|
| **stdio** | Your MCP client, on demand | One person on one computer |
| **HTTP on your computer + tunnel** | You (a terminal, a startup script) | Your own app on the same machine, receiving the webhook through a tunnel |
| **HTTP on a server / Docker** | Docker, systemd, your platform | Several agents or teammates, always on |

## Remote mode (Streamable HTTP)

```bash
MCP_TRANSPORT=http
MCP_HTTP_AUTH_TOKEN=$(openssl rand -hex 32)   # clients send it as a Bearer token
MCP_HTTP_PORT=3000                            # default
MCP_HTTP_HOST=127.0.0.1                       # default; use 0.0.0.0 only behind a proxy
```

| Endpoint | Purpose |
|---|---|
| `POST /mcp` | MCP over Streamable HTTP (stateless), `Authorization: Bearer <token>` |
| `GET/POST /webhook` | Meta webhook, when `WHATSAPP_APP_SECRET` is set |
| `GET /healthz` | Liveness check: `{"ok":true,"version":"0.3.1"}` |

Every request is independent (stateless mode), so the server can sit behind a load balancer or restart at any time. The webhook stays on the same port, so a single tunnel or reverse proxy covers both.

## Docker

```bash
docker run -d --name whatsapp-mcp --restart unless-stopped -p 127.0.0.1:3000:3000 \
  -e WHATSAPP_ACCESS_TOKEN=EAAG... \
  -e WHATSAPP_PHONE_NUMBER_ID=123 \
  -e WHATSAPP_BUSINESS_ACCOUNT_ID=456 \
  -e MCP_HTTP_AUTH_TOKEN=$(openssl rand -hex 32) \
  -e WHATSAPP_APP_SECRET=... -e WHATSAPP_WEBHOOK_VERIFY_TOKEN=... \
  -e WHATSAPP_INBOX_FILE=/data/inbox.jsonl \
  -e WHATSAPP_OPTOUT_FILE=/data/optout.jsonl \
  -e WHATSAPP_AUDIT_FILE=/data/audit.jsonl \
  -e WHATSAPP_IDEMPOTENCY_FILE=/data/idempotency.jsonl \
  -v whatsapp-mcp-data:/data \
  ghcr.io/kallebesiqueira-dev/whatsapp-cloud-mcp
```

The image runs as a non-root user, listens on port 3000 in HTTP mode and has a built-in health check.

::: danger Keep the opt-out file on a volume
Without `WHATSAPP_OPTOUT_FILE` on persistent storage, the list of people who asked to stop is lost when the container is recreated, and they could be messaged again.
:::

## On your own computer, with a tunnel

This is how a desktop app (for example a CRM running on Windows) uses the server:

1. Start the server in HTTP mode on `127.0.0.1` with a token.
2. Your app talks to `http://127.0.0.1:3100/mcp`.
3. A tunnel (`cloudflared tunnel run`, `ngrok`) exposes **your app's** webhook URL to Meta, and the app forwards the signed body to the MCP server. See [Use it from your app](./integration).

On Windows, a small launcher script that restarts the server if it crashes and is started by your app's startup `.bat` works well.

## Behind a reverse proxy

```nginx
location /mcp     { proxy_pass http://127.0.0.1:3000; proxy_read_timeout 120s; }
location /webhook { proxy_pass http://127.0.0.1:3000; }
location /healthz { proxy_pass http://127.0.0.1:3000; }
```

Terminate TLS at the proxy. Meta only calls https webhooks.

## Checklist before going live

- [ ] Permanent System User token, not the 24-hour one.
- [ ] `WHATSAPP_DRY_RUN` removed.
- [ ] `WHATSAPP_OPTOUT_FILE`, `WHATSAPP_IDEMPOTENCY_FILE`, `WHATSAPP_INBOX_FILE` and `WHATSAPP_AUDIT_FILE` on persistent storage.
- [ ] One replica, or sticky routing / shared storage for the opt-out and idempotency files.
- [ ] `MCP_HTTP_AUTH_TOKEN` long and random, `MCP_HTTP_HOST` on `127.0.0.1` unless a proxy sits in front.
- [ ] Webhook subscribed to **messages**, with the app secret set.
- [ ] `WHATSAPP_MAX_PER_MINUTE` suited to your messaging limit.
- [ ] Your client or app asks a person before every send.
