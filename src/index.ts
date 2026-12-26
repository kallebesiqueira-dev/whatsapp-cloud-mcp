#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { Inbox } from "./inbox.js";
import { registerTools } from "./tools.js";
import { startWebhookServer } from "./webhook.js";
import { createWhatsApp } from "./whatsapp.js";

export const VERSION = "0.1.0";

// stdout is reserved for the MCP protocol: log to stderr only.
const log = (msg: string) => process.stderr.write(`[whatsapp-cloud-mcp] ${msg}\n`);

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    log((error as Error).message);
    process.exit(1);
  }

  const inbox = new Inbox(config.inboxFile);
  const webhook = startWebhookServer(config, inbox, log);
  const wa = createWhatsApp(config);

  const server = new McpServer(
    { name: "whatsapp-cloud-mcp", version: VERSION },
    {
      instructions:
        "Tools for the official WhatsApp Business Cloud API. To start a conversation, or when the contact has not written in the last 24 hours, use send_template; free-form tools (send_text, send_media, send_buttons, send_list) only work inside the 24h window. Always confirm recipients and message content with the user before sending.",
    },
  );
  registerTools(server, wa, inbox, webhook != null);

  await server.connect(new StdioServerTransport());
  log(`ready (phone ${config.phoneNumberId}${config.dryRun ? ", DRY RUN" : ""}${webhook ? ", inbox on" : ""})`);
}

main().catch((error) => {
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
