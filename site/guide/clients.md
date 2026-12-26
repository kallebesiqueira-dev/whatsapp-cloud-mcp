# <img class="char" src="/char-config.svg" alt=""> Client setup

The server speaks MCP over **stdio** (the client starts it) or **Streamable HTTP** (you run it once and clients connect with a token). Replace the example values with yours.

::: code-group

```json [Claude Desktop]
// claude_desktop_config.json
{
  "mcpServers": {
    "whatsapp": {
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": {
        "WHATSAPP_ACCESS_TOKEN": "EAAG...",
        "WHATSAPP_PHONE_NUMBER_ID": "1234567890",
        "WHATSAPP_BUSINESS_ACCOUNT_ID": "9876543210"
      }
    }
  }
}
```

```bash [Claude Code]
claude mcp add whatsapp \
  -e WHATSAPP_ACCESS_TOKEN=EAAG... \
  -e WHATSAPP_PHONE_NUMBER_ID=1234567890 \
  -e WHATSAPP_BUSINESS_ACCOUNT_ID=9876543210 \
  -- npx -y github:kallebesiqueira-dev/whatsapp-cloud-mcp
```

```json [Cursor]
// ~/.cursor/mcp.json
{
  "mcpServers": {
    "whatsapp": {
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": { "WHATSAPP_ACCESS_TOKEN": "EAAG...", "WHATSAPP_PHONE_NUMBER_ID": "1234567890" }
    }
  }
}
```

```json [VS Code]
// .vscode/mcp.json
{
  "servers": {
    "whatsapp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": { "WHATSAPP_ACCESS_TOKEN": "EAAG...", "WHATSAPP_PHONE_NUMBER_ID": "1234567890" }
    }
  }
}
```

```json [Remote (HTTP)]
{
  "mcpServers": {
    "whatsapp": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer <MCP_HTTP_AUTH_TOKEN>" }
    }
  }
}
```

:::

## Checking it works

Ask the agent to call `server_status`. It answers with the phone number id, whether templates and the webhook are enabled, dry run, the allowlist, the per-minute cap and how many contacts opted out. It never shows the token.

## Keeping secrets out of config files

Clients pass the `env` block to the server process. If you'd rather not keep the token in the client's JSON, start the server from a small script that reads a `.env` file, or run it in [HTTP mode](./deployment#remote-mode-streamable-http) so the token lives only on the server.
