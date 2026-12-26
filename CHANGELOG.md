# Changelog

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
