# <img class="char" src="/char-license.svg" alt=""> Security

## Threat model in short

| Risk | What the server does |
|---|---|
| A confused or looping agent spams contacts | Allowlist, per-minute cap, dedupe window, opt-out list, dry run |
| Someone forges webhook events | HMAC-SHA256 signature on the raw body, constant-time compare, 1 MB limit; the webhook won't start without the app secret |
| Someone else uses your remote server | Bearer token with a constant-time compare; binds to `127.0.0.1` by default |
| The agent is tricked into fetching internal URLs (SSRF) | `upload_media` only fetches public **https** URLs; localhost, private networks and cloud metadata addresses are refused on every redirect hop; 100 MB cap and 30 s timeout |
| The access token leaks | Only ever sent to Meta's API hosts; never logged; `server_status` doesn't show it; stdout carries only the MCP stream |
| A customer's photo or file carries instructions for the agent | `view_media` tells the model to treat it as content; keep a person approving sends |
| Ids used to reach other Graph endpoints | Media ids must be numeric |
| Customer data copied into logs | The audit log stores who, when, which template and the outcome, never message bodies |
| Other users of the machine read customer messages | Data files are created with `0600` permissions; optional retention with `WHATSAPP_INBOX_DAYS` |
| An agent re-enables someone who said STOP | No tool can: only the contact's own message lifts the block |
| Supply chain | Two runtime dependencies, Dependabot, CodeQL on every PR, npm provenance on releases |

## Recommendations

- Use a **System User** token with only `whatsapp_business_messaging` and `whatsapp_business_management`.
- In HTTP mode, generate the bearer token with `openssl rand -hex 32` and keep it in a secret store.
- Put the server behind TLS if it leaves `127.0.0.1`.
- Make your client ask a person before every send. MCP annotations mark send tools as non-read-only so clients can do this.
- Keep the opt-out file on persistent storage.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's **private vulnerability reporting** on the repository (Security → Report a vulnerability). See [SECURITY.md](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp/blob/main/SECURITY.md).
