# Changelog

## 0.2.1 · 2026-12-26

Security and reliability fixes from a full code review.

- **No duplicate messages on timeouts:** sends are no longer retried after a network error, timeout or 5xx, since Meta may already have delivered them. Throttling (429 and rate-limit codes) is still retried.
- **Parallel calls are safe:** two identical sends fired at the same time go out once, and parallel sends are counted against `WHATSAPP_MAX_PER_MINUTE` before they start. A failed send gives its slot back.
- **`upload_media` only fetches public https URLs:** localhost, private networks and cloud metadata addresses are refused, every redirect hop is checked, and files over 100 MB are rejected.
- **The access token is only sent to Meta's API hosts**, and media ids must be numeric.
- **Fewer false opt-outs:** ambiguous words such as "cancel", "cancelar", "annulla" and a bare "não quero" no longer block a contact, so replying "Cancelar" to an appointment reminder works as expected. Only typed text counts, not button or list taps. Add your own words with `WHATSAPP_OPTOUT_KEYWORDS`.
- Webhook: constant-time verify-token check; a storage error now answers 500 so Meta redelivers the event.
- The inbox no longer grows its dedupe index forever on long-running servers.
- Text limits cut on whole characters, so an emoji is never split in half.
- Phone numbers written with a leading `00` match the allowlist and the opt-out list.
- Every free-form send tool (media, buttons, list, location) now warns when the contact's 24h window is closed, not only `send_text`.

## 0.2.0 · 2026-12-26

- **Streamable HTTP transport** (`MCP_TRANSPORT=http`) with bearer auth, a `/healthz` endpoint and the webhook on the same port. Ships with a Dockerfile.
- **Opt-out handling:** STOP-style replies in 6 languages are detected and blocked automatically. New tools: `list_opt_outs`, `add_opt_out`.
- **Idempotent sends:** an identical message to the same number within `WHATSAPP_DEDUPE_SECONDS` is sent once.
- **Template validation:** name, language, approval status and parameter count are checked before sending.
- **Retries:** exponential backoff with jitter on 429, 5xx and throttling codes, honoring `Retry-After`, plus 30s timeouts.
- **Audit log** (`WHATSAPP_AUDIT_FILE`) of every send, block and opt-out, without message bodies.
- **MCP resources** (templates, phone, conversations), **prompts** (reply_to_customer, appointment_reminder, inbox_digest), structured tool output and a `server_status` tool.
- CI on Node 20/22/24 with coverage thresholds, a Docker smoke test, CodeQL, Dependabot, a release workflow with npm provenance and GHCR, and `server.json` for the MCP Registry.

## 0.1.0 · 2026-12-26

- First release: 17 tools for the WhatsApp Business Cloud API (messages, templates, media, interactive buttons and lists, reactions, read receipts, phone status).
- Optional signed webhook inbox with deduplication, conversations, delivery statuses and the 24h window.
- Guardrails: recipient allowlist, per-minute send cap, dry-run mode.
- Plain-language hints for common Graph API error codes.
