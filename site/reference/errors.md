# Errors & hints

When Meta refuses a call, the tool result says what happened and, for the most common codes, what to do next. The agent reads the hint, so it can usually fix the call on its own.

| Code | Meaning | Hint the agent gets |
|---|---|---|
| `131062` | A one-time-password template was sent to a user id | Use the person's phone number |
| `131047` | Outside the 24-hour window | Send an approved template instead of free text |
| `131026` | Recipient can't receive the message | Not on WhatsApp, old app version, or hasn't accepted the terms |
| `131030` | Number not on the test number's list | Add it in the Meta dashboard (WhatsApp → API Setup) |
| `132001` | Template doesn't exist for that name/language | Check `list_templates` for the exact name and language code |
| `132000` | Wrong number of template values | Check the placeholders in the template body |
| `131056` | Too many messages to the same person | Pair rate limit: slow down |
| `130429` | Throughput limit | Retried automatically with backoff; try again shortly |
| `131049` | Meta held back a marketing message | Try later or use a utility template |
| `190` | Token expired or invalid | Generate a new one; a System User token doesn't expire |
| `100` | Invalid parameter | Check the phone number id, WABA id and fields |

## Errors from the guardrails

These never reach Meta:

| Message starts with | Cause |
|---|---|
| `… opted out of messages` | The contact asked to stop |
| `Recipient … is not in WHATSAPP_ALLOWED_RECIPIENTS` | Allowlist is on and the number isn't in it |
| `Rate limit reached` | `WHATSAPP_MAX_PER_MINUTE` hit in the last minute |
| `Template "…" does not exist` / `has no "…" version` / `is PENDING` / `expects N body parameter(s)` | Template validation |
| `… is not a valid phone number` | Use the international format, e.g. `+5575999990000` |
| `Only public https URLs can be uploaded` / `points to a private or local address` | `upload_media` protection |
| `Delivery uncertain: …` | The send timed out or got a 5xx; Meta may have delivered it. Don't retry blindly |
| `Not sent: the same message … timed out … may already have been delivered` | Check the message didn't arrive, then repeat with `confirm_resend: true` |
| `This idempotency_key was already used for a different message` | Use a new key per message |

## Retries

| Situation | Reads | Sends |
|---|---|---|
| HTTP 429 or a throttling code (4, 17, 341, 80007, 130429) | retried | retried |
| Timeout, network error, HTTP 5xx, codes 1, 2, 131000 | retried | **not retried**: reported as `Delivery uncertain`, and an identical resend is blocked for `WHATSAPP_UNCERTAIN_MINUTES` |
| Any other error | not retried | not retried |

Up to 3 attempts, exponential backoff with jitter, honoring `Retry-After` (at most 30 s).
