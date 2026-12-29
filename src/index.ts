#!/usr/bin/env node
import { timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AuditLog } from "./audit.js";
import { IdempotencyStore } from "./idempotency.js";
import { loadConfig, type Config } from "./config.js";
import { createDemo, DEMO_INSTRUCTIONS } from "./demo.js";
import { formatDoctor, runDoctor } from "./doctor.js";
import { Inbox, type InboxEvent } from "./inbox.js";
import { createOptOutHandler, createOptOutMatcher, SuppressionList } from "./optout.js";
import { registerPrompts, registerResources } from "./resources.js";
import { registerTools, type ToolContext } from "./tools.js";
import { createWebhookHandler, readBody, startWebhookServer, type WebhookListener } from "./webhook.js";
import { createWhatsApp } from "./whatsapp.js";

export const VERSION = "0.4.0";

// stdout is reserved for the MCP protocol: log to stderr only.
const log = (msg: string) => process.stderr.write(`[whatsapp-cloud-mcp] ${msg}\n`);

const INSTRUCTIONS =
  "Tools for the official WhatsApp Business Cloud API. To start a conversation, or when the contact has not written in the last 24 hours, use send_template; free-form tools (send_text, send_media, send_buttons, send_list) only work inside the 24h window. Contacts who replied STOP/PARAR/SAIR are blocked automatically, until they write START/VOLTAR themselves. To hold a conversation, send and then call wait_for_reply; photos customers send can be opened with view_media. If a send returns 'Delivery uncertain', do not retry: check get_messages or ask the person first. Pass an idempotency_key (e.g. a task or order id) when the same request might be retried. Always confirm recipients and message content with the user before sending.";

function buildServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: "whatsapp-cloud-mcp", version: VERSION }, { instructions: INSTRUCTIONS + (ctx.wa.config.demo ? DEMO_INSTRUCTIONS : "") });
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
function startHttp(config: Config, ctx: ToolContext, onEvents: (e: InboxEvent[]) => void): Promise<Server> {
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
  server.on("error", (error) => {
    log(`could not listen on ${config.http.host}:${config.http.port}: ${error.message}`);
    process.exit(1);
  });
  return new Promise((resolve) =>
    server.listen(config.http.port, config.http.host, () => {
      log(`MCP over HTTP on http://${config.http.host}:${config.http.port}${config.http.path}${webhook ? ` · webhook ${config.webhook.path}` : ""}`);
      resolve(server);
    }),
  );
}

const HELP = `whatsapp-cloud-mcp ${VERSION}

  whatsapp-cloud-mcp            start the MCP server (stdio, or HTTP with MCP_TRANSPORT=http)
  whatsapp-cloud-mcp --demo     start with simulated contacts: no Meta account, nothing is sent
  whatsapp-cloud-mcp doctor     check token, number, templates, webhook and files
  whatsapp-cloud-mcp --version

Docs: https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp
`;

/** Commands for people. Returns false when the MCP server should start. */
async function runCommand(args: string[]): Promise<boolean> {
  const [command] = args;
  if (command === "doctor") {
    const checks = await runDoctor();
    process.stdout.write(formatDoctor(checks));
    process.exitCode = checks.some((c) => c.state === "fail") ? 1 : 0;
    return true;
  }
  if (command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(HELP);
    return true;
  }
  if (command === "--version" || command === "-v") {
    process.stdout.write(`${VERSION}\n`);
    return true;
  }
  if (command === "--demo" || command === "demo") process.env.WHATSAPP_DEMO = "true";
  return false;
}

async function main() {
  if (await runCommand(process.argv.slice(2))) return;
  let config: Config;
  try {
    config = loadConfig();
  } catch (error) {
    log((error as Error).message);
    process.exit(1);
  }

  const inbox = new Inbox(config.inboxFile, { days: config.inboxDays });
  const suppression = new SuppressionList(config.suppressionFile);
  const audit = new AuditLog(config.auditFile);
  const idempotency = new IdempotencyStore(config.idempotencyFile);
  const isOptOut = createOptOutMatcher(config.optOutKeywords);
  const identities = (contact: string) => inbox.identities(contact);
  const mask = (contact: string) => `${contact.slice(0, -4)}••••`;

  const onEvents = createOptOutHandler(
    suppression,
    isOptOut,
    (contact) => {
      audit.write({ action: "opt_out", to: contact, outcome: "blocked" });
      log(`opt-out recorded for ${mask(contact)}`);
    },
    {
      identities,
      onOptIn: (contact) => {
        audit.write({ action: "opt_in", to: contact, outcome: "unblocked" });
        log(`${mask(contact)} asked to receive messages again`);
      },
    },
  );
  if (!config.suppressionFile && config.inboxFile) {
    // Without an opt-out file, a STOP saved in the inbox (before a restart, or by another process) still counts.
    const replay = createOptOutHandler(suppression, isOptOut, undefined, { identities });
    replay(inbox.messages({ limit: Infinity }));
    inbox.onSynced = replay;
    suppression.beforeRead = () => inbox.sync();
  }
  const demo = config.demo ? createDemo(inbox, onEvents) : null;
  const wa = createWhatsApp(config, { suppression, audit, idempotency, fetchImpl: demo?.fetchImpl });

  const servers: (Server | WebhookListener)[] = [];
  const shutdown = () => {
    for (const s of servers) s.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (config.transport === "http") {
    const ctx: ToolContext = { wa, inbox, suppression, webhookEnabled: config.demo || config.webhook.appSecret != null };
    if (config.webhook.appSecret) {
      inbox.maintain();
      setInterval(() => inbox.maintain(), 60 * 60_000).unref();
    }
    servers.push(await startHttp(config, ctx, onEvents));
  } else {
    const webhook = startWebhookServer(config, inbox, log, onEvents);
    if (webhook) servers.push(webhook);
    const server = buildServer({
      wa,
      inbox,
      suppression,
      get webhookEnabled() {
        return config.demo || webhook?.listening === true || (webhook != null && config.inboxFile != null);
      },
      get inboxMode() {
        if (config.demo) return "simulated";
        if (!webhook) return "off";
        if (webhook.listening) return "on";
        return config.inboxFile ? "shared (another process receives the webhook)" : "off (port in use by another process)";
      },
    });
    await server.connect(new StdioServerTransport());
  }
  log(`ready v${VERSION} (${config.transport}, phone ${config.phoneNumberId}${config.demo ? ", DEMO: nothing is sent" : config.dryRun ? ", DRY RUN" : ""})`);
}

main().catch((error) => {
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
