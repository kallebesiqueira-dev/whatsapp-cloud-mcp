# Changelog

## Unreleased

**Fixed**

- **`wait_for_reply` could repeat a message it had already returned:** `since` compares whole seconds (WhatsApp timestamps have no milliseconds), so a message from the same second as the send passed the filter again. The new `after_message_id` takes the `messageId` of a send (or the id of the last message seen) and returns only what arrived after it; `since` remains as the fallback when that event hasn't arrived yet.

## 0.4.0

**New**

- **Demo mode:** `--demo` (or `WHATSAPP_DEMO=true`) starts with simulated contacts and templates. No Meta account, no token, nothing sent; the guardrails are the real ones.
- **`doctor`:** checks token and expiry, permissions, number quality, templates, webhook subscription and files, and says how to fix each problem. `--help` and `--version` too.
- **`view_media`:** the agent can look at photos and stickers customers send, and read text files.
- **`wait_for_reply`:** waits up to 50 s for a contact to write back. Send results now include `sentAt`.
- **WhatsApp usernames:** messages from people who hide their phone number are kept instead of dropped, and every send tool accepts a user id (BSUID).
- **Opting back in:** a contact who said STOP can write START, VOLTAR, RIATTIVA… to receive messages again. No tool can do it for them.
- `WHATSAPP_INBOX_DAYS` forgets received messages after a number of days.

**Fixed**

- **A STOP could block nobody:** WhatsApp reports many Brazilian numbers without the ninth digit, so the opt-out, the allowlist, the 24h window and message lookup treated `557998855745` and `+55 79 99885-5745` as two people. They are now one, as are Mexico's extra 1 and Argentina's extra 9. Existing opt-out files are read correctly.
- **Two clients on one machine:** when the webhook port was taken, the second server crashed. It now keeps working, reads the shared files and takes over the port when the first one closes. Opt-outs and idempotency keys are shared the same way.
- A message delivered late no longer closes the 24h window or shows up as the latest one.
- If the disk refused an event, Meta's redelivery was ignored as a duplicate. It is now stored.
- Without `WHATSAPP_OPTOUT_FILE`, opt-outs are rebuilt from the inbox file after a restart.
- In HTTP mode the server said "ready" before it was listening.

**Changed**

- Default Graph API version is now `v27.0`. `WHATSAPP_GRAPH_VERSION` still overrides it.
- `get_phone_info` reads `whatsapp_business_manager_messaging_limit`, since Meta deprecated `messaging_limit_tier`.
- Data files are readable only by your user (`0600`), and missing folders are created.
- Docs: Meta charges for free-form replies since 1 October 2026, after 1,000 per number each month.

## 0.3.1 follow-ups

- **Install from npm:** the READMEs and the docs site now use `npx -y @kallebegallo/whatsapp-cloud-mcp`, with an npm badge.
- **npm trusted publishing:** the release job runs npm 11 on Node 24, so once the package has a trusted publisher on npmjs.com it publishes over OIDC and `NPM_TOKEN` can be deleted.
- The release job no longer fails when the GitHub release already exists.
- **MCP Registry:** a new workflow publishes `server.json` to the official registry on every `v*` tag (and on demand), after the npm version is public. `server.json` uses the 2025-12-11 schema and a description within the registry's 100-character limit.

## 0.3.1 · 2026-12-26

- **npm package name:** the package is published as `@kallebegallo/whatsapp-cloud-mcp`. The unscoped name `whatsapp-cloud-mcp` on npm belongs to another project, so `server.json` no longer points the MCP Registry at it. The command stays `whatsapp-cloud-mcp`, and `npx -y github:kallebesiqueira-dev/whatsapp-cloud-mcp` keeps working.
- **Release checks:** the release workflow stops before publishing when the tag, `package.json` and `server.json` disagree on the version.
- Build and `prepare` work on Windows (`chmod` only runs outside win32).
- Removed six unused icons from `docs/assets/anim`.

## 0.3.0 · 2026-12-26

- **Caller idempotency keys:** every send tool accepts an optional `idempotency_key`. A keyed message is sent at most once for `WHATSAPP_IDEMPOTENCY_HOURS` (24 h), across retries, parallel calls and restarts (`WHATSAPP_IDEMPOTENCY_FILE`). Reusing a key for a different message is refused; a definite failure frees the key.
- **Uncertain deliveries are tracked:** after a timeout, network error or 5xx the tool answers `Delivery uncertain` and an identical send is blocked for `WHATSAPP_UNCERTAIN_MINUTES` (15) unless `confirm_resend: true`. This closes the gap where an agent retrying by hand could double-send a message that had in fact arrived.
- `server_status` shows how keys are stored and the resend block; the audit log records `uncertain` outcomes.
- Docs: the three dedupe layers, why the server doesn't fall back to a template on its own, and what changes with several replicas.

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
