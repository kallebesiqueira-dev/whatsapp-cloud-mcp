import { contactKey } from "./phone.js";

export interface Config {
  /** Simulated WhatsApp: nothing reaches Meta. */
  demo: boolean;
  accessToken: string;
  phoneNumberId: string;
  wabaId: string | null;
  graphVersion: string;
  /** People the server may message (normalized phone numbers or user ids). Empty = any number. */
  allowedRecipients: string[];
  /** When true, send tools validate and return the payload without calling Meta. */
  dryRun: boolean;
  /** Max outgoing messages per minute (0 = no limit). */
  maxPerMinute: number;
  webhook: {
    port: number | null;
    host: string;
    verifyToken: string | null;
    appSecret: string | null;
    path: string;
  };
  /** Where received messages are persisted (JSON lines). null = memory only. */
  inboxFile: string | null;
  /** Forget received messages after this many days (0 = keep the latest 5000 events). */
  inboxDays: number;
  /** Append-only JSON-lines log of every outgoing action. */
  auditFile: string | null;
  /** Opt-out (STOP) list, persisted as JSON lines. */
  suppressionFile: string | null;
  /** Identical sends to the same number within this window are returned once (0 = off). */
  dedupeSeconds: number;
  /** Where caller idempotency keys and uncertain sends are remembered (JSON lines). null = memory only. */
  idempotencyFile: string | null;
  /** How long a caller idempotency key is remembered. */
  idempotencyHours: number;
  /** How long an identical send is blocked after a timeout/5xx that may have delivered it. */
  uncertainMinutes: number;
  /** Extra opt-out keywords on top of the built-in list (whole-message match). */
  optOutKeywords: string[];
  /** Check template name, status and parameter count before sending. */
  validateTemplates: boolean;
  transport: "stdio" | "http";
  http: { port: number; host: string; authToken: string | null; path: string };
}

export const DEFAULT_GRAPH_VERSION = "v27.0";

function bool(value: string | undefined): boolean {
  return value != null && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function opt(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Everything a demo needs, and nothing of the real account: no token, no files, no webhook port. */
function demoEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    WHATSAPP_ACCESS_TOKEN: "demo",
    WHATSAPP_PHONE_NUMBER_ID: "100000000000001",
    WHATSAPP_BUSINESS_ACCOUNT_ID: "100000000000002",
    MCP_TRANSPORT: env.MCP_TRANSPORT,
    MCP_HTTP_PORT: env.MCP_HTTP_PORT,
    MCP_HTTP_HOST: env.MCP_HTTP_HOST,
    MCP_HTTP_PATH: env.MCP_HTTP_PATH,
    MCP_HTTP_AUTH_TOKEN: env.MCP_HTTP_AUTH_TOKEN,
  };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const demo = bool(source.WHATSAPP_DEMO);
  const env = demo ? demoEnv(source) : source;
  const accessToken = opt(env.WHATSAPP_ACCESS_TOKEN);
  const phoneNumberId = opt(env.WHATSAPP_PHONE_NUMBER_ID);
  const missing = [
    !accessToken && "WHATSAPP_ACCESS_TOKEN",
    !phoneNumberId && "WHATSAPP_PHONE_NUMBER_ID",
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}. ` +
        "See https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp#-configuration, or run with --demo to try it without a Meta account.",
    );
  }

  const webhookPort = opt(env.WHATSAPP_WEBHOOK_PORT);
  const transport = (opt(env.MCP_TRANSPORT) ?? "stdio").toLowerCase() === "http" ? "http" : "stdio";
  const authToken = opt(env.MCP_HTTP_AUTH_TOKEN);
  if (transport === "http" && !authToken) {
    throw new Error("MCP_TRANSPORT=http requires MCP_HTTP_AUTH_TOKEN (clients send it as a Bearer token).");
  }
  return {
    demo,
    accessToken: accessToken!,
    phoneNumberId: phoneNumberId!,
    wabaId: opt(env.WHATSAPP_BUSINESS_ACCOUNT_ID),
    graphVersion: opt(env.WHATSAPP_GRAPH_VERSION) ?? DEFAULT_GRAPH_VERSION,
    allowedRecipients: (env.WHATSAPP_ALLOWED_RECIPIENTS ?? "")
      .split(",")
      .map(contactKey)
      .filter(Boolean),
    dryRun: bool(env.WHATSAPP_DRY_RUN),
    maxPerMinute: int(env.WHATSAPP_MAX_PER_MINUTE, 20),
    webhook: {
      port: webhookPort ? int(webhookPort, 0) || null : null,
      host: opt(env.WHATSAPP_WEBHOOK_HOST) ?? "127.0.0.1",
      verifyToken: opt(env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
      appSecret: opt(env.WHATSAPP_APP_SECRET),
      path: opt(env.WHATSAPP_WEBHOOK_PATH) ?? "/webhook",
    },
    inboxFile: opt(env.WHATSAPP_INBOX_FILE),
    inboxDays: int(env.WHATSAPP_INBOX_DAYS, 0),
    auditFile: opt(env.WHATSAPP_AUDIT_FILE),
    suppressionFile: opt(env.WHATSAPP_OPTOUT_FILE),
    dedupeSeconds: int(env.WHATSAPP_DEDUPE_SECONDS, 60),
    idempotencyFile: opt(env.WHATSAPP_IDEMPOTENCY_FILE),
    idempotencyHours: int(env.WHATSAPP_IDEMPOTENCY_HOURS, 24) || 24,
    uncertainMinutes: int(env.WHATSAPP_UNCERTAIN_MINUTES, 15),
    optOutKeywords: (env.WHATSAPP_OPTOUT_KEYWORDS ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    validateTemplates: env.WHATSAPP_VALIDATE_TEMPLATES == null ? true : bool(env.WHATSAPP_VALIDATE_TEMPLATES),
    transport,
    http: {
      port: int(env.MCP_HTTP_PORT, 3000) || 3000,
      host: opt(env.MCP_HTTP_HOST) ?? "127.0.0.1",
      authToken,
      path: opt(env.MCP_HTTP_PATH) ?? "/mcp",
    },
  };
}
