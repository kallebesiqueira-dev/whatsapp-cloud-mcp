# <img class="char" src="/char-shield.svg" alt=""> Guardrails

An agent can loop, retry, misread a number or act on a stale plan. Every send goes through the same pipeline, whichever tool the agent picks, so the rules always hold.

```mermaid
flowchart TD
    A[Tool call from agent] --> B[Normalize to E.164]
    B --> I{Identical send in<br/>the dedupe window?}
    I -- yes --> Y2[Return the first result<br/>no second message]
    I -- no --> C{Opted out?}
    C -- yes --> X1[Blocked · audited]
    C -- no --> D{In allowlist?}
    D -- no --> X2[Blocked · audited]
    D -- yes --> E{Slot free under<br/>per-minute cap?}
    E -- no --> X3[Rate limited]
    E -- yes --> F{Template?}
    F -- yes --> G{Exists · APPROVED ·<br/>right language · right values?}
    G -- no --> X4[Clear error before Meta]
    G -- yes --> H
    F -- no --> H{Dry run?}
    H -- yes --> Y1[Return payload · audited]
    H -- no --> J[POST to Graph API]
    J -- "429 / throttled" --> K[Backoff + jitter,<br/>honor Retry-After] --> J
    J -- ok --> Y3[wamid · audited]
    J -- "timeout / 5xx" --> Y5[Error, not retried:<br/>it may have been delivered]
    J -- business error --> Y4[Error + hint]
```

## Consent

- **Automatic opt-out:** when a contact types a stop word as the whole message, the number is added to the suppression list and every later send to it is blocked, even if the agent insists.
- Built-in words: `stop`, `unsubscribe`, `opt out`, `parar`, `sair`, `descadastrar`, `não quero receber`, `baja`, `darme de baja`, `basta`, `disiscrivimi`, `abmelden`, `stopp`, `arrêter`, `se désabonner` and a few variants. Matching ignores case, accents and punctuation.
- **Not opt-outs:** "Cancelar", "cancel", "annulla" or a bare "não quero", which usually answer a question ("Do you want to keep Tuesday?"). Button and list taps never count either.
- Add your own words with `WHATSAPP_OPTOUT_KEYWORDS=chega,pode parar`.
- `add_opt_out` blocks a number by hand; `list_opt_outs` shows the list. There is deliberately no tool to *remove* an opt-out: re-enabling messages for someone who said stop is a human decision. Edit the file set in `WHATSAPP_OPTOUT_FILE` to undo a mistake.

## Allowlist

`WHATSAPP_ALLOWED_RECIPIENTS=+5575999990000,+393331234567` limits sends to those numbers. Use it while testing, or permanently for internal notifications.

## Rate limit

`WHATSAPP_MAX_PER_MINUTE` (default 20) caps sends per minute. Parallel sends reserve their slot before they start, so ten calls fired at once can't all slip through; a send that fails gives its slot back.

## No double messages

- An identical message to the same number within `WHATSAPP_DEDUPE_SECONDS` (default 60) is sent once. A duplicate gets the first result back, marked `duplicate: true`. This also holds for two identical calls fired at the same moment.
- A send that **times out or gets a 5xx** is not retried automatically: Meta may already have delivered it. The agent gets the error and can check `get_message_status` before trying again.
- Throttling (HTTP 429 and Meta's rate-limit codes) is retried up to 3 times with exponential backoff, jitter and `Retry-After`, because Meta rejects those calls before doing anything.

## Dry run

`WHATSAPP_DRY_RUN=true` runs the whole pipeline and returns the JSON that would be posted, without calling Meta.

## Audit log

`WHATSAPP_AUDIT_FILE=./audit.jsonl` appends one line per send, block, duplicate, error and opt-out:

```json
{"at":"2026-12-26T14:03:11.204Z","action":"send_template","to":"5575999990000","type":"template","template":"reminder","messageId":"wamid.HBgM...","outcome":"sent"}
```

Message bodies are never written, so the log answers "who got what kind of message, when, and did it work" without becoming a copy of customer conversations.
