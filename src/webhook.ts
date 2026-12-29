import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Config } from "./config.js";
import type { Inbox, InboxEvent } from "./inbox.js";

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verifySignature(rawBody: string | Buffer, header: string | null | undefined, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const received = Buffer.from(header.slice(7), "utf8");
  const expected = Buffer.from(createHmac("sha256", appSecret).update(rawBody).digest("hex"), "utf8");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function describeMessage(m: Rec): { kind: string; text: string; mediaId: string | null } {
  const kind = str(m.type) ?? "unknown";
  const inner = rec(m[kind]);
  switch (kind) {
    case "text":
      return { kind, text: str(rec(m.text)?.body) ?? "", mediaId: null };
    case "interactive": {
      const i = rec(m.interactive);
      const reply = rec(i?.button_reply) ?? rec(i?.list_reply);
      return { kind, text: str(reply?.title) ?? "", mediaId: null };
    }
    case "button":
      return { kind, text: str(rec(m.button)?.text) ?? "", mediaId: null };
    case "reaction":
      return { kind, text: str(rec(m.reaction)?.emoji) ?? "", mediaId: null };
    case "location": {
      const l = rec(m.location);
      return { kind, text: `${l?.latitude},${l?.longitude}${str(l?.name) ? ` (${l?.name})` : ""}`, mediaId: null };
    }
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker":
      return { kind, text: str(inner?.caption) ?? str(inner?.filename) ?? `[${kind}]`, mediaId: str(inner?.id) };
    default:
      return { kind, text: `[${kind}]`, mediaId: null };
  }
}

/** Flattens a Cloud API webhook payload into inbox events (messages + delivery statuses). */
export function parseWebhook(body: unknown): InboxEvent[] {
  const events: InboxEvent[] = [];
  for (const entry of arr(rec(body)?.entry)) {
    for (const change of arr(rec(entry)?.changes)) {
      const c = rec(change);
      if (str(c?.field) !== "messages") continue;
      const value = rec(c?.value);
      if (!value) continue;
      // People with a username may come without a phone number: only the user id is always there.
      const profiles = new Map<string, { name: string | null; username: string | null; userId: string | null }>();
      for (const contact of arr(value.contacts)) {
        const ct = rec(contact);
        const profile = rec(ct?.profile);
        const userId = str(ct?.user_id);
        const info = { name: str(profile?.name), username: str(profile?.username), userId };
        for (const id of [str(ct?.wa_id), userId]) if (id) profiles.set(id, info);
      }
      for (const message of arr(value.messages)) {
        const m = rec(message);
        const id = str(m?.id);
        const phone = str(m?.from);
        const from = phone ?? str(m?.from_user_id);
        if (!m || !id || !from) continue;
        const profile = profiles.get(from) ?? profiles.get(str(m.from_user_id) ?? "");
        const { kind, text, mediaId } = describeMessage(m);
        events.push({
          type: "message",
          id,
          from,
          userId: str(m.from_user_id) ?? profile?.userId ?? null,
          username: profile?.username ?? null,
          name: profile?.name ?? null,
          kind,
          text,
          mediaId,
          replyTo: str(rec(m.context)?.id),
          timestamp: Number(str(m.timestamp) ?? 0) * 1000 || Date.now(),
        });
      }
      for (const status of arr(value.statuses)) {
        const s = rec(status);
        const id = str(s?.id);
        const state = str(s?.status);
        if (!s || !id || !state) continue;
        const err = rec(arr(s.errors)[0]);
        events.push({
          type: "status",
          id,
          recipient: str(s.recipient_id) ?? str(s.recipient_user_id) ?? "",
          status: state,
          error: err ? `${err.code ?? ""} ${str(err.title) ?? str(err.message) ?? ""}`.trim() : null,
          timestamp: Number(str(s.timestamp) ?? 0) * 1000 || Date.now(),
        });
      }
    }
  }
  return events;
}

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

/**
 * Handler for Meta webhooks: GET verification + signed POST events.
 * `onEvents` runs after the events are stored (used for opt-out detection).
 */
export function createWebhookHandler(
  config: Config,
  inbox: Inbox,
  onEvents: (events: InboxEvent[]) => void = () => {},
): RequestHandler {
  const { verifyToken, appSecret } = config.webhook;
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET") {
      const ok =
        url.searchParams.get("hub.mode") === "subscribe" &&
        verifyToken != null &&
        sameSecret(url.searchParams.get("hub.verify_token") ?? "", verifyToken);
      const challenge = url.searchParams.get("hub.challenge");
      if (ok && challenge) res.writeHead(200, { "content-type": "text/plain" }).end(challenge);
      else res.writeHead(403).end("forbidden");
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    readBody(req, 1_000_000).then(
      (raw) => {
        if (!appSecret || !verifySignature(raw, req.headers["x-hub-signature-256"] as string | undefined, appSecret)) {
          res.writeHead(401).end("invalid signature");
          return;
        }
        let events: InboxEvent[];
        try {
          events = parseWebhook(JSON.parse(raw.toString("utf8")));
        } catch {
          res.writeHead(400).end("invalid json");
          return;
        }
        try {
          inbox.add(events);
          onEvents(events);
        } catch {
          // e.g. disk full: answer 500 so Meta delivers the event again later
          res.writeHead(500).end("could not store event");
          return;
        }
        res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
      },
      () => {
        if (!res.headersSent) res.writeHead(413).end("payload too large");
      },
    );
  };
}

export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export interface WebhookListener {
  /** False while another process holds the port. */
  readonly listening: boolean;
  close(): void;
}

/**
 * Standalone webhook server (used with the stdio transport). Every MCP client starts its own
 * copy of this server, so the port is often taken by a sibling: that must not crash this one.
 * It keeps trying in the background and takes over when the other process exits.
 */
export function startWebhookServer(
  config: Config,
  inbox: Inbox,
  log: (msg: string) => void,
  onEvents?: (events: InboxEvent[]) => void,
  retryMs = 15_000,
): WebhookListener | null {
  const { port, host, appSecret, path } = config.webhook;
  if (!port) return null;
  if (!appSecret) {
    log("WHATSAPP_WEBHOOK_PORT is set but WHATSAPP_APP_SECRET is missing: webhook disabled (unsigned events are refused).");
    return null;
  }
  const handler = createWebhookHandler(config, inbox, onEvents);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") return void res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    if (url.pathname !== path) return void res.writeHead(404).end();
    handler(req, res);
  });
  let retry: NodeJS.Timeout | undefined;
  let closed = false;
  let warned = false;
  const listen = () => void (closed || server.listen(port, host));
  server.on("listening", () => {
    warned = false;
    log(`Webhook listening on http://${host}:${port}${path}`);
    inbox.maintain();
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (!warned) {
      warned = true;
      log(
        error.code !== "EADDRINUSE"
          ? `Webhook could not listen on ${host}:${port}: ${error.message}. Sending still works.`
          : `Port ${port} is taken, probably by this server running in another client. Sending still works. ` +
              (config.inboxFile
                ? "Messages are read from the shared WHATSAPP_INBOX_FILE."
                : "Set WHATSAPP_INBOX_FILE (the same path in every client) to read messages here too."),
      );
    }
    if (!server.listening) retry = setTimeout(listen, retryMs).unref();
  });
  const upkeep = setInterval(() => server.listening && inbox.maintain(), 60 * 60_000).unref();
  listen();
  return {
    get listening() {
      return server.listening;
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(upkeep);
      server.close();
    },
  };
}
