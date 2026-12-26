# Contributing

Thanks for helping! Bug reports, docs fixes and new message types are all welcome.

## Setup

```bash
git clone https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp
cd whatsapp-cloud-mcp
npm install
npm test
```

## Guidelines

- Keep the server dependency-light. The only runtime dependencies are `@modelcontextprotocol/sdk` and `zod`.
- Every new Graph API call gets a unit test with a fake `fetch` (see `test/whatsapp.test.ts`). Tests never hit the network.
- Tool descriptions are prompts: write them for the model. Say when a tool works (the 24h window or templates) and what to do instead.
- Never log tokens or message bodies to stdout. stdout is the MCP stream, so use stderr.
- Open a PR against `main` with a short description and, for new tools, an example prompt.

## Ideas

Check the [roadmap](https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp#-roadmap) and the issues labelled `good first issue`.
