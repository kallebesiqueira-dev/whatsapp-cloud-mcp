# <img class="char" src="/char-clock.svg" alt=""> Templates & the 24-hour window

WhatsApp has one rule that shapes everything an agent does:

> A business can send **free-form** messages (text, media, buttons, lists, location, reactions) only within **24 hours of the customer's last message**. To start a conversation, or after 24 hours of silence, it must send an **approved template**.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Closed
    Closed --> Open: customer sends a message
    Open --> Open: customer writes again (timer resets)
    Open --> Closed: 24h without customer messages
    Closed --> Closed: business sends send_template
```

## How the server helps the agent

- Every free-form tool says in its description that it only works inside the window.
- With the webhook on, `get_messages` returns the window state (`open`, `expiresAt`) together with the messages, and every free-form send to a contact whose window is closed comes back with a note telling the agent to use `send_template`.
- If the agent tries anyway, Meta answers error **131047** and the server adds the hint *use an approved template instead*.

### Why it doesn't switch to a template by itself

The server returns the error and lets the agent (and the person approving) choose. Picking a template is a business decision: which one, in which language, with which values, and whether a **marketing** template (which costs money and needs consent) is appropriate. A silent fallback would send the customer something nobody approved.

It also doesn't refuse a free-form send in advance: the inbox only knows messages received since the server started, so it could be wrong about a window that is actually open. It warns instead, and Meta has the final word.

## Templates

Templates are created in WhatsApp Manager or with `create_template`, and Meta reviews them (usually minutes, sometimes hours). Only **APPROVED** templates can be sent.

Placeholders are numbered: <code v-pre>Hi {{1}}, your appointment is on {{2}}.</code> When sending, `body_params` fills them in order:

```json
{
  "to": "+5575999990000",
  "name": "appointment_reminder",
  "language": "pt_BR",
  "body_params": ["Ana", "Tuesday at 14:00"]
}
```

### Checked before sending

With `WHATSAPP_BUSINESS_ACCOUNT_ID` set, the server checks every template send against a 5-minute cache of your templates:

| Problem | What the agent sees |
|---|---|
| Name doesn't exist | `Template "remider" does not exist… Did you mean: reminder?` |
| Wrong language | `Template "reminder" has no "en_US" version. Available: pt_BR, it.` |
| Not approved yet | `Template "reminder" (pt_BR) is PENDING, not APPROVED.` |
| Wrong number of values | <code v-pre>expects 2 body parameter(s) but got 1. Body: "Hi {{1}}…"</code> |

The mistake is caught before it reaches Meta, so it doesn't count against your number. Turn this off with `WHATSAPP_VALIDATE_TEMPLATES=false`.

### Categories

| Category | Use it for |
|---|---|
| `UTILITY` | Reminders, confirmations, order and account updates |
| `MARKETING` | Offers and promotions. Meta may decide not to deliver some (error 131049) |
| `AUTHENTICATION` | One-time codes |
