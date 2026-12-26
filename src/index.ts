#!/usr/bin/env node
import { timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AuditLog } from "./audit.js";
import { IdempotencyStore } from "./idempotency.js";
import { loadConfig, type Config } from "./config.js";
import { Inbox, type InboxEvent } from "./inbox.js";
import { createOptOutHandler, createOptOutMatcher, SuppressionList } from "./optout.js";
import { registerPrompts, registerResources } from "./resources.js";
import { registerTools, type ToolContext } from "./tools.js";
import { createWebhookHandler, readBody, startWebhookServer } from "./webhook.js";
import { createWhatsApp } from "./whatsapp.js";

export const VERSION = "0.3.0";

// stdout is reserved for the MCP protocol: log to stderr only.
const log = (msg: string) => process.stderr.write(`[whatsapp-cloud-mcp] ${msg}\n`);

const INSTRUCTIONS =
  "Tools for the official WhatsApp Business Cloud API. To start a conversation, or when the contact has not written in the last 24 hours, use send_template; free-form tools (send_text, send_media, send_buttons, send_list) only work inside the 24h window. Contacts who replied STOP/PARAR/SAIR are blocked automatically. If a send returns 'Delivery uncertain', do not retry: check get_messages or ask the person first. Pass an idempotency_key (e.g. a task or order id) when the same request might be retried. Always confirm recipients and message content with the user before sending.";

function buildServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: "whatsapp-cloud-mcp", version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, ctx);
  registerResources(server, ctx);
  registerPrompts(server);
  return server;
}

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** One HTTP server: MCP (Streamable HTTP, stateless), the Meta webhook and a health check. */
function startHttp(config: Config, ctx: ToolContext, onEvents: (e: InboxEvent[]) => void): Server {
  const webhook = config.webhook.appSecret ? createWebhookHandler(config, ctx.inbox, onEvents) : null;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, version: VERSION }));
      return;
    }
    if (webhook && url.pathname === config.webhook.path) return webhook(req, res);
    if (url.pathname !== config.http.path) return void res.writeHead(404).end();

    const auth = req.headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !sameToken(auth.slice(7), config.http.authToken!)) {
      res.writeHead(401, { "www-authenticate": "Bearer" }).end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    if (req.method !== "POST") {
      // Stateless mode: no server-initiated SSE streams or sessions to resume.
      res.writeHead(405, { allow: "POST" }).end();
      return;
    }
    try {
      const body = JSON.parse((await readBody(req, 4_000_000)).toString("utf8") || "null");
      const mcp = buildServer(ctx);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(400, { "content-type": "application/json" }).end(
          JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: (error as Error).message }, id: null }),
        );
      }
    }
  });
  server.listen(config.http.port, config.http.host, () =>
    log(`MCP over HTTP on http://${config.http.host}:${config.http.port}${config.http.path}${webhook ? ` · webhook ${config.webhook.path}` : ""}`),
  );
  return server;
}

async function main() {
  let config: Config;
  try {
    config = loadConfig();
  } catch (error) {
    log((error as Error).message);
    process.exit(1);
  }

  const inbox = new Inbox(config.inboxFile);
  const suppression = new SuppressionList(config.suppressionFile);
  const audit = new AuditLog(config.auditFile);
  const idempotency = new IdempotencyStore(config.idempotencyFile);
  const wa = createWhatsApp(config, { suppression, audit, idempotency });

  const onEvents = createOptOutHandler(suppression, createOptOutMatcher(config.optOutKeywords), (contact) => {
    audit.write({ action: "opt_out", to: contact, outcome: "blocked" });
    log(`opt-out recorded for ${contact.slice(0, -4)}••••`);
  });

  const servers: Server[] = [];
  const shutdown = () => {
    for (const s of servers) s.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (config.transport === "http") {
    const ctx: ToolContext = { wa, inbox, suppression, webhookEnabled: config.webhook.appSecret != null };
    servers.push(startHttp(config, ctx, onEvents));
  } else {
    const webhook = startWebhookServer(config, inbox, log, onEvents);
    if (webhook) servers.push(webhook);
    const server = buildServer({ wa, inbox, suppression, webhookEnabled: webhook != null });
    await server.connect(new StdioServerTransport());
  }
  log(`ready v${VERSION} (${config.transport}, phone ${config.phoneNumberId}${config.dryRun ? ", DRY RUN" : ""})`);
}

main().catch((error) => {
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
