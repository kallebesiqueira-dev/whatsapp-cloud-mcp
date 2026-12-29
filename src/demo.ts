import { deflateSync } from "node:zlib";
import type { FetchLike } from "./graph.js";
import type { Inbox, InboxEvent } from "./inbox.js";
import { contactKey, isUserId } from "./phone.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Invented people. Each one shows something an agent has to handle. */
export const DEMO_CONTACTS = {
  /** Friendly customer, window open, sent a photo. */
  ana: { from: "5511900000001", name: "Ana (demo)" },
  /** Hides the phone number behind a username. */
  leo: { from: "US.10000000000000000002", userId: "US.10000000000000000002", username: "leo.demo", name: "Leo (demo)" },
  /** Wrote 30 hours ago: free text fails, only a template works. */
  giulia: { from: "390000000003", name: "Giulia (demo)" },
  /** Answers STOP to whatever you send. */
  marco: { from: "390000000004", name: "Marco (demo)" },
} as const;

const PHOTO_ID = "900000000000001";

type Rec = Record<string, unknown>;
const TEMPLATES: Rec[] = [
  { id: "1", name: "hello_world", language: "en_US", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hello! This is a test message." }] },
  { id: "2", name: "appointment_reminder", language: "en_US", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hi {{1}}, a reminder of your appointment {{2}}. Can you make it?" }] },
  { id: "3", name: "lembrete_agendamento", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Olá {{1}}, lembrete do seu horário {{2}}. Podemos confirmar?" }] },
  { id: "4", name: "promemoria_appuntamento", language: "it", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Ciao {{1}}, ti ricordiamo l'appuntamento {{2}}. Confermi?" }] },
  { id: "5", name: "summer_offer", language: "en_US", status: "PENDING", category: "MARKETING", components: [{ type: "BODY", text: "{{1}}, 20% off this week." }] },
];

function crc32(data: Buffer): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** A coral-to-violet swatch drawn here, so the package ships no image file. */
export function demoPhoto(width = 320, height = 200): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = x / (width - 1);
      rows.set([255 - 135 * t, 111 - 30 * t, 97 + 123 * t].map(Math.round), y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const failure = (code: number, message: string, status = 400) => reply({ error: { code, message } }, status);

export interface DemoOptions {
  /** Delay before a simulated person answers (tests use 0). */
  replyMs?: number;
}

/**
 * A WhatsApp that lives in memory. It answers the same Graph API calls and applies the same
 * rules (24h window, template approval), then the contacts write back through the same path
 * as real webhook events, so every guardrail runs for real and nothing leaves the machine.
 */
export function createDemo(inbox: Inbox, onEvents: (events: InboxEvent[]) => void, options: DemoOptions = {}): { fetchImpl: FetchLike } {
  const replyMs = options.replyMs ?? 2500;
  const templates = TEMPLATES.map((t) => ({ ...t }));
  let counter = 0;
  const deliver = (events: InboxEvent[]) => {
    inbox.add(events);
    onEvents(events);
  };
  const later = (ms: number, fn: () => void) => void setTimeout(fn, ms).unref();

  type Contact = { from: string; name: string; userId?: string; username?: string };
  const write = (c: Contact, text: string, extra: Partial<Extract<InboxEvent, { type: "message" }>> = {}): InboxEvent => ({
    type: "message",
    id: `wamid.DEMO.IN.${++counter}`,
    from: c.from,
    userId: c.userId ?? null,
    username: c.username ?? null,
    name: c.name,
    kind: "text",
    text,
    mediaId: null,
    replyTo: null,
    timestamp: Date.now(),
    ...extra,
  });

  const { ana, leo, giulia, marco } = DEMO_CONTACTS;
  const ago = (ms: number) => ({ timestamp: Date.now() - ms });
  deliver([
    write(giulia, "Grazie, a presto!", ago(30 * HOUR)),
    write(marco, "How much is a haircut?", ago(3 * HOUR)),
    write(leo, "Hi! Do you have anything free on Friday afternoon?", ago(22 * MINUTE)),
    write(ana, "Oi! Dá pra fazer minhas unhas nessa cor?", ago(6 * MINUTE)),
    write(ana, "[image]", { kind: "image", mediaId: PHOTO_ID, ...ago(5 * MINUTE) }),
  ]);

  /** What the person answers to a given message. */
  function answer(contact: Contact, message: Rec): Partial<Extract<InboxEvent, { type: "message" }>> & { text: string } {
    if (contact.from === marco.from) return { text: "STOP" };
    const interactive = message.interactive as { type?: string; action?: Rec } | undefined;
    if (interactive?.type === "button") {
      const buttons = interactive.action?.buttons as { reply: { title: string } }[];
      return { kind: "interactive", text: buttons[0].reply.title };
    }
    if (interactive?.type === "list") {
      const sections = interactive.action?.sections as { rows: { title: string }[] }[];
      return { kind: "interactive", text: sections.flatMap((s) => s.rows)[0].title };
    }
    if (contact.from === ana.from) return { text: "Perfeito, obrigada! 💜" };
    if (contact.from === giulia.from) return { text: "Sì, confermo!" };
    return { text: "Great, thank you!" };
  }

  function sendMessage(message: Rec): Response {
    if (message.status === "read") return reply({ success: true });
    const target = String(message.recipient ?? message.to);
    const type = String(message.type);
    if (type === "template") {
      const t = message.template as { name: string; language: { code: string } };
      const found = templates.find((x) => x.name === t.name && x.language === t.language.code);
      if (!found || found.status !== "APPROVED") return failure(132001, "Template name does not exist in the translation");
    } else if (!inbox.windowOpen(target).open) {
      return failure(131047, "Re-engagement message");
    }
    const id = `wamid.DEMO.OUT.${++counter}`;
    const contact: Contact = Object.values(DEMO_CONTACTS).find((c) => contactKey(c.from) === contactKey(target)) ?? { from: target, name: "Demo contact" };
    const status = (state: string): InboxEvent => ({ type: "status", id, recipient: target, status: state, error: null, timestamp: Date.now() });
    later(replyMs * 0.1, () => deliver([status("sent"), status("delivered")]));
    later(replyMs * 0.5, () => deliver([status("read")]));
    if (type !== "reaction") later(replyMs, () => deliver([write(contact, "", { replyTo: id, ...answer(contact, message) })]));
    return reply({ messaging_product: "whatsapp", contacts: [{ input: target }], messages: [{ id }] });
  }

  const fetchImpl: FetchLike = async (raw, init) => {
    const url = new URL(raw);
    if (url.hostname === "lookaside.fbsbx.com") {
      return new Response(new Uint8Array(demoPhoto()), { headers: { "content-type": "image/png" } });
    }
    // upload_media fetches the person's own public URL before handing it to WhatsApp.
    if (url.hostname !== "graph.facebook.com") return fetch(raw, init);
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/^\/v[\d.]+/, "");
    const body = (typeof init?.body === "string" ? JSON.parse(init.body) : {}) as Rec;

    if (path.endsWith("/message_templates")) {
      const name = url.searchParams.get("name");
      if (method === "GET") {
        const status = url.searchParams.get("status");
        return reply({ data: templates.filter((t) => (!name || String(t.name).includes(name)) && (!status || t.status === status)) });
      }
      if (method === "DELETE") {
        const kept = templates.filter((t) => t.name !== name);
        if (kept.length === templates.length) return failure(100, "Template not found");
        templates.splice(0, templates.length, ...kept);
        return reply({ success: true });
      }
      const created = { ...body, id: String(100 + ++counter), status: "PENDING" };
      templates.push(created);
      later(replyMs * 4, () => (created.status = "APPROVED"));
      return reply({ id: created.id, status: "PENDING", category: body.category });
    }
    if (path.endsWith("/messages") && method === "POST") return sendMessage(body);
    if (path.endsWith("/media") && method === "POST") return reply({ id: String(900000000000100 + ++counter) });
    if (path === "/100000000000001") {
      return reply({
        id: "100000000000001",
        display_phone_number: "+1 000-000-0000",
        verified_name: "Demo Studio",
        quality_rating: "GREEN",
        code_verification_status: "VERIFIED",
        platform_type: "CLOUD_API",
        whatsapp_business_manager_messaging_limit: "TIER_250",
      });
    }
    if (/^\/9\d{14}$/.test(path)) {
      return reply({ id: path.slice(1), url: "https://lookaside.fbsbx.com/demo", mime_type: "image/png", file_size: demoPhoto().length });
    }
    return failure(100, `Not available in demo mode: ${method} ${path}`);
  };
  return { fetchImpl };
}

export const DEMO_INSTRUCTIONS =
  " DEMO MODE IS ON: contacts, messages and replies are simulated and nothing reaches WhatsApp. Say so when you report a result. Contacts: " +
  Object.values(DEMO_CONTACTS)
    .map((c) => `${c.name} ${isUserId(c.from) ? c.from : `+${c.from}`}`)
    .join(", ") +
  ". Ana sent a photo (view_media), Leo hides his number, Giulia's 24h window is closed (needs a template) and Marco answers STOP to any message. They reply a few seconds after a send: use wait_for_reply.";
