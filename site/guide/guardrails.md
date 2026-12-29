# <img class="char" src="/char-shield.svg" alt=""> Guardrails

An agent can loop, retry, misread a number or act on a stale plan. Every send goes through the same pipeline, whichever tool the agent picks, so the rules always hold.

```mermaid
flowchart TD
    A[Tool call from agent] --> B[Identify the person<br/>number or user id]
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
- **Opting back in:** the contact lifts the block by typing `start`, `resume`, `voltar`, `quero voltar`, `riattiva`, `reanudar`, `starten`, `reprendre` or a few variants. A STOP that is delivered late never overrides a newer opt-in, or the other way round.

## One person, one contact

WhatsApp doesn't always report a number the way people write it. The server treats these as the same person in the opt-out list, the allowlist, the 24h window, the inbox and duplicate detection:

| Case | Same person |
|---|---|
| Brazil, ninth digit | `557998855745` and `+55 79 99885-5745` |
| Mexico, extra 1 | `5215512345678` and `+52 55 1234 5678` |
| Argentina, extra 9 | `5491123456789` and `+54 11 2345 6789` |
| Username with hidden number | The user id (`US.1349…`) and the phone, once a message showed both |

Messages still go to the number exactly as you gave it.

## Allowlist

`WHATSAPP_ALLOWED_RECIPIENTS=+5575999990000,+393331234567` limits sends to those numbers. Use it while testing, or permanently for internal notifications.

## Rate limit

`WHATSAPP_MAX_PER_MINUTE` (default 20) caps sends per minute. Parallel sends reserve their slot before they start, so ten calls fired at once can't all slip through; a send that fails gives its slot back.

## No double messages

Meta's messages API has no idempotency key of its own, so the server provides three layers:

| Layer | Key | Lasts | Protects against |
|---|---|---|---|
| **Caller key** (`idempotency_key`) | Chosen by the caller, e.g. an order or task id | `WHATSAPP_IDEMPOTENCY_HOURS` (24 h), on disk with `WHATSAPP_IDEMPOTENCY_FILE` | Retries by the caller, a crash and restart, the same job running twice |
| **Content fingerprint** | SHA-256 of recipient, type, content and reply context, made by the server | `WHATSAPP_DEDUPE_SECONDS` (60 s), in memory | An agent repeating itself, two identical calls fired at the same moment |
| **Uncertain delivery** | Same fingerprint | `WHATSAPP_UNCERTAIN_MINUTES` (15 min), on disk | Re-sending a message that timed out but may have arrived |

- **With a caller key**, a message goes out at most once while the key is remembered. Repeats get the first result back with `duplicate: true`. Reusing a key for a *different* message is refused. A definite failure (for example 131047) frees the key so a corrected retry can go out.
- **After a timeout, network error or 5xx**, the server never retries by itself and answers `Delivery uncertain`. An identical send is then refused until someone checks the message didn't arrive (`get_messages`, `get_message_status`, or asking the person) and repeats the call with `confirm_resend: true`.
- Throttling (HTTP 429 and Meta's rate-limit codes) is retried up to 3 times with exponential backoff, jitter and `Retry-After`, because Meta rejects those calls before doing anything.

::: tip Apps: use your own ids as keys
If your app has a record for the message (a pending action, an order, a reminder), pass its id as `idempotency_key`. Then one click on "Send" means one message, whatever happens between your app and Meta.
:::

::: warning Several replicas
The fingerprint window lives in each process's memory, while processes on the same machine share the inbox, opt-out and key files. Behind a load balancer, either send each caller to the same replica (sticky routing) or put those files on shared storage.
:::

## Dry run

`WHATSAPP_DRY_RUN=true` runs the whole pipeline and returns the JSON that would be posted, without calling Meta.

## Audit log

`WHATSAPP_AUDIT_FILE=./audit.jsonl` appends one line per send, block, duplicate, error and opt-out:

```json
{"at":"2026-12-26T14:03:11.204Z","action":"send_template","to":"5575999990000","type":"template","template":"reminder","messageId":"wamid.HBgM...","outcome":"sent"}
```

Message bodies are never written, so the log answers "who got what kind of message, when, and did it work" without becoming a copy of customer conversations.
