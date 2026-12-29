# <img class="char" src="/char-inbox.svg" alt=""> Receiving messages

The inbox is optional. Turn it on and the agent can read replies, list conversations, check delivery statuses and know whether the 24-hour window is open.

## Enable the webhook

```bash
WHATSAPP_WEBHOOK_PORT=8787
WHATSAPP_APP_SECRET=...            # App settings → Basic → App secret
WHATSAPP_WEBHOOK_VERIFY_TOKEN=...  # any string you choose
WHATSAPP_INBOX_FILE=./inbox.jsonl  # optional: keep messages across restarts
WHATSAPP_OPTOUT_FILE=./optout.jsonl # remember who said STOP
```

The server refuses to start the webhook without `WHATSAPP_APP_SECRET`, because unsigned events can't be trusted.

## Expose it to Meta

Meta needs a public https URL. During development a tunnel is the easiest way:

```bash
cloudflared tunnel --url http://127.0.0.1:8787
# or
ngrok http 8787
```

In the Meta dashboard, open **WhatsApp → Configuration → Webhook**:

1. Callback URL: `https://<your-tunnel>/webhook`
2. Verify token: the value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
3. Subscribe to the **messages** field.

## How events are checked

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

- The signature is checked on the raw body with a constant-time compare. Bodies over 1 MB are refused.
- Meta retries deliveries; each message and each status is stored once.
- If the event can't be stored (for example, a full disk) the server answers 500, so Meta delivers it again later.
- The inbox keeps the latest 5,000 events. Set `WHATSAPP_INBOX_DAYS` to also forget them after a number of days.
- The files are readable only by your user (`0600`).
- If the port is taken by the same server in another client, this one reads the shared `WHATSAPP_INBOX_FILE` and takes over when the other closes.

## Hold a conversation

Send tools return `sentAt`. Pass it to `wait_for_reply` as `since` and the agent gets the answer as soon as it arrives (up to 50 s per call). When the customer sends a photo, `view_media` opens it from the message's `mediaId`.

## Already have a webhook?

Meta allows one webhook URL per app. If your application already receives WhatsApp events, keep it as the public endpoint and **forward the same signed body** to the MCP server's `/webhook`, keeping the `X-Hub-Signature-256` header. The MCP server verifies it with the same app secret. [Use it from your app](./integration#forwarding-the-webhook) shows how.

## Opt-outs

When a contact **types** a stop word (STOP, PARAR, SAIR, BASTA, DISISCRIVIMI, STOPP, ARRÊTER and others, as the whole message), the number goes on the suppression list and every later send to it is blocked. Button and list taps never count, and words like "Cancelar" stay normal replies, so a client can cancel an appointment without being blocked. See [Guardrails → Consent](./guardrails#consent).
