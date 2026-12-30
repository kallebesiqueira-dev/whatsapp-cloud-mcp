import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createDemo, DEMO_CONTACTS, demoPhoto } from "../src/demo.js";
import { formatDoctor, runDoctor } from "../src/doctor.js";
import { SendGuard } from "../src/guard.js";
import { IdempotencyStore } from "../src/idempotency.js";
import { Inbox, type InboxMessage } from "../src/inbox.js";
import { createOptOutHandler, isOptOutMessage, SuppressionList } from "../src/optout.js";
import { contactKey, isUserId, toRecipient } from "../src/phone.js";
import { registerTools } from "../src/tools.js";
import { parseWebhook, startWebhookServer } from "../src/webhook.js";
import { createWhatsApp } from "../src/whatsapp.js";

const env = { WHATSAPP_ACCESS_TOKEN: "tok-secret", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "999", WHATSAPP_VALIDATE_TEMPLATES: "false" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const tmp = (name: string) => join(mkdtempSync(join(tmpdir(), "wa-")), name);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3_600_000;

const SHORT = "557998855745"; // how WhatsApp reports many Brazilian mobiles
const LONG = "+55 79 99885-5745"; // how people write them
const USER = "BR.13491208655302741918";

let n = 0;
const msg = (from: string, text: string, timestamp = Date.now(), extra: Partial<InboxMessage> = {}): InboxMessage => ({
  type: "message", id: `m${++n}`, from, name: null, kind: "text", text, mediaId: null, replyTo: null, timestamp, ...extra,
});

describe("one person, several spellings of the number", () => {
  it("matches Brazil with and without the ninth digit, Mexico's 1 and Argentina's 9", () => {
    expect(contactKey(SHORT)).toBe(contactKey(LONG));
    expect(contactKey("5215512345678")).toBe(contactKey("+52 55 1234 5678"));
    expect(contactKey("5491123456789")).toBe(contactKey("+54 11 2345 6789"));
  });
  it("leaves landlines and other countries alone", () => {
    expect(contactKey("557932112233")).toBe("557932112233");
    expect(contactKey("0041791234567")).toBe("41791234567");
  });
  it("a STOP from the short form blocks the long one, also after a restart and in old files", () => {
    const file = tmp("optout.jsonl");
    writeFileSync(file, `${JSON.stringify({ contact: SHORT, at: 1, reason: "old format" })}\n`);
    expect(new SuppressionList(file).has(LONG)).toBe(true);
    const guard = new SendGuard({ allowedRecipients: [], maxPerMinute: 0 }, Date.now, new SuppressionList(file));
    expect(() => guard.check(LONG)).toThrow(/opted out/);
  });
  it("allowlist, 24h window and message lookup agree too", () => {
    const guard = new SendGuard({ allowedRecipients: loadConfig({ ...env, WHATSAPP_ALLOWED_RECIPIENTS: LONG }).allowedRecipients, maxPerMinute: 0 });
    expect(() => guard.check(SHORT)).not.toThrow();
    const inbox = new Inbox();
    inbox.add([msg(SHORT, "oi")]);
    expect(inbox.windowOpen(LONG).open).toBe(true);
    expect(inbox.messages({ from: LONG })).toHaveLength(1);
  });
  it("the same message to both spellings goes out once", async () => {
    let calls = 0;
    const wa = createWhatsApp(loadConfig(env), async () => (calls++, json({ messages: [{ id: "x" }] })));
    await wa.sendText(LONG, "oi");
    expect((await wa.sendText(SHORT, "oi")).duplicate).toBe(true);
    expect(calls).toBe(1);
  });
});

describe("people who hide their phone number", () => {
  const payload = (contact: object, message: object) => ({ entry: [{ changes: [{ field: "messages", value: { contacts: [contact], messages: [{ id: `w${++n}`, timestamp: "1798480000", type: "text", text: { body: "oi" }, ...message }] } }] }] });

  it("keeps messages that carry only a user id", () => {
    const [e] = parseWebhook(payload({ user_id: USER, profile: { name: "Ana", username: "ana" } }, { from_user_id: USER }));
    expect(e).toMatchObject({ from: USER, userId: USER, username: "ana", name: "Ana" });
  });
  it("sends to a user id with `recipient`, and to a phone with `to`", async () => {
    const bodies: Record<string, unknown>[] = [];
    const wa = createWhatsApp(loadConfig({ ...env, WHATSAPP_ALLOWED_RECIPIENTS: USER }), async (_u, i) => (bodies.push(JSON.parse(String(i?.body))), json({ messages: [{ id: "x" }] })));
    await wa.sendText(USER, "oi");
    expect(bodies[0]).toMatchObject({ recipient: USER });
    expect(bodies[0]).not.toHaveProperty("to");
    expect(toRecipient("+39 333 1234567")).toBe("393331234567");
    expect(isUserId("US.ENT.11815799212886844830")).toBe(true);
  });
  it("one conversation when the same person is seen with and without a number", () => {
    const inbox = new Inbox();
    inbox.add([msg(SHORT, "first", 1000, { userId: USER }), msg(USER, "second", 2000, { userId: USER })]);
    expect(inbox.conversations()).toMatchObject([{ contact: SHORT, lastMessage: "second", count: 2 }]);
    expect(inbox.messages({ from: LONG }).map((m) => m.text)).toEqual(["first", "second"]);
  });
  it("a STOP without a number also blocks the number, whenever it shows up", () => {
    const inbox = new Inbox();
    const list = new SuppressionList();
    const handle = createOptOutHandler(list, isOptOutMessage, undefined, { identities: (c) => inbox.identities(c) });
    const receive = (m: InboxMessage) => (inbox.add([m]), handle([m]));
    receive(msg(USER, "PARAR", 1000, { userId: USER }));
    expect(list.has(LONG)).toBe(false); // not linked yet
    receive(msg(SHORT, "ok", 2000, { userId: USER }));
    expect(list.has(LONG)).toBe(true);
  });
});

describe("opting back in", () => {
  const setup = () => {
    const file = tmp("optout.jsonl");
    const list = new SuppressionList(file);
    const events: string[] = [];
    return { file, list, events, handle: createOptOutHandler(list, isOptOutMessage, () => events.push("out"), { onOptIn: () => events.push("in") }) };
  };
  it("VOLTAR lifts the block for good, STOP brings it back", () => {
    const { file, list, events, handle } = setup();
    handle([msg(SHORT, "Parar!", 1000)]);
    handle([msg(SHORT, "Voltar", 2000)]);
    expect(list.has(LONG)).toBe(false);
    expect(new SuppressionList(file).has(LONG)).toBe(false);
    handle([msg(SHORT, "stop", 3000)]);
    expect(new SuppressionList(file).has(LONG)).toBe(true);
    expect(events).toEqual(["out", "in", "out"]);
  });
  it("a late or repeated old STOP doesn't undo a newer VOLTAR, nor the reverse", () => {
    const { list, handle } = setup();
    handle([msg(SHORT, "stop", 1000), msg(SHORT, "voltar", 5000), msg(SHORT, "stop", 1000)]);
    expect(list.has(LONG)).toBe(false);
    handle([msg(SHORT, "stop", 9000), msg(SHORT, "voltar", 6000)]);
    expect(list.has(LONG)).toBe(true);
  });
  it("means nothing for someone who never opted out", () => {
    const { list, events, handle } = setup();
    handle([msg(SHORT, "voltar")]);
    expect([list.list(), events]).toEqual([[], []]);
  });
});

describe("late deliveries", () => {
  it("an old message arriving last neither closes the window nor becomes the latest", () => {
    const inbox = new Inbox();
    inbox.add([msg(SHORT, "new"), msg(SHORT, "old", Date.now() - 96 * HOUR)]);
    expect(inbox.windowOpen(SHORT).open).toBe(true);
    expect(inbox.conversations()[0].lastMessage).toBe("new");
    expect(inbox.messages({ from: SHORT, limit: 1 })[0].text).toBe("new");
  });
});

describe("files", () => {
  it("are private to the user and created with their folder", () => {
    const file = tmp("deep/er/inbox.jsonl");
    new Inbox(file).add([msg(SHORT, "oi")]);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(new Inbox(file).messages()).toHaveLength(1);
  });
  it("two processes share messages, opt-outs and sent keys", () => {
    const [i, o, k] = [tmp("i"), tmp("o"), tmp("k")];
    const [a, b] = [new Inbox(i), new Inbox(i)];
    a.add([msg(SHORT, "oi")]);
    expect(b.messages()).toHaveLength(1);
    const [s1, s2] = [new SuppressionList(o), new SuppressionList(o)];
    s1.add(SHORT, "stop");
    expect(s2.has(LONG)).toBe(true);
    const [k1, k2] = [new IdempotencyStore(k), new IdempotencyStore(k)];
    k1.set({ key: "k:order-0001", state: "sent", fingerprint: "f", messageId: "x", to: "1", expiresAt: Date.now() + HOUR });
    expect(k2.get("k:order-0001")?.state).toBe("sent");
  });
  it("survive a crash in the middle of a line", () => {
    const file = tmp("inbox.jsonl");
    writeFileSync(file, `${JSON.stringify(msg(SHORT, "one"))}\n{"type":"mess`);
    const inbox = new Inbox(file);
    inbox.add([msg(SHORT, "two")]);
    expect(new Inbox(file).messages().map((m) => m.text)).toEqual(["one", "two"]);
  });
  it("forget messages past the retention period and shrink, without confusing a second reader", () => {
    const file = tmp("inbox.jsonl");
    let now = Date.now();
    const options = { days: 30, now: () => now };
    const inbox = new Inbox(file, options);
    const reader = new Inbox(file, options);
    inbox.add([msg(SHORT, "old", now)]);
    expect(reader.messages()).toHaveLength(1);
    now += 40 * 24 * HOUR;
    inbox.add([msg(SHORT, "new", now)]);
    inbox.maintain();
    expect(readFileSync(file, "utf8")).not.toContain('"old"');
    inbox.add([msg(SHORT, "newer", now)]);
    expect(reader.messages().map((m) => m.text)).toContain("newer");
    expect(new Inbox(file, options).messages().map((m) => m.text)).toEqual(["new", "newer"]);
  });
  it("an event the disk refused is accepted when Meta sends it again", () => {
    const file = tmp("inbox.jsonl");
    const inbox = new Inbox(file);
    mkdirSync(file); // a folder where the file should be: every write fails
    const e = msg(SHORT, "oi");
    expect(() => inbox.add([e])).toThrow();
    rmdirSync(file);
    inbox.add([e]);
    expect(new Inbox(file).messages()).toHaveLength(1);
  });
});

describe("webhook port already in use", () => {
  it("keeps running and takes over when the other process leaves", async () => {
    const other = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => other.once("listening", r));
    const port = (other.address() as AddressInfo).port;
    const logs: string[] = [];
    const config = loadConfig({ ...env, WHATSAPP_APP_SECRET: "s", WHATSAPP_WEBHOOK_PORT: String(port) });
    const hook = startWebhookServer(config, new Inbox(), (m) => logs.push(m), undefined, 20)!;
    await wait(80);
    expect(hook.listening).toBe(false);
    expect(logs.filter((l) => l.includes("is taken"))).toHaveLength(1); // said once, not on every retry
    await new Promise((r) => other.close(r));
    for (let i = 0; i < 50 && !hook.listening; i++) await wait(20);
    expect(hook.listening).toBe(true);
    hook.close();
  });
});

describe("phone info", () => {
  it("asks for the current limit field and copes with accounts that lack it", async () => {
    const urls: string[] = [];
    const wa = createWhatsApp(loadConfig(env), async (url) => {
      urls.push(url);
      return url.includes("messaging_limit") ? json({ error: { code: 100, message: "nonexisting field" } }, 400) : json({ quality_rating: "GREEN" });
    });
    expect(await wa.phoneInfo()).toEqual({ quality_rating: "GREEN" });
    expect(urls[0]).toContain("/v27.0/");
    expect(urls[0]).toContain("whatsapp_business_manager_messaging_limit");
    expect(urls.join()).not.toContain("messaging_limit_tier");
  });
});

async function connect(options: { fetchImpl: (url: string, init?: RequestInit) => Promise<Response>; inbox?: Inbox; suppression?: SuppressionList }) {
  const inbox = options.inbox ?? new Inbox();
  const suppression = options.suppression ?? new SuppressionList();
  const wa = createWhatsApp(loadConfig({ ...env, WHATSAPP_VALIDATE_TEMPLATES: "true" }), { fetchImpl: options.fetchImpl, suppression });
  const server = new McpServer({ name: "t", version: "0" });
  registerTools(server, { wa, inbox, suppression, webhookEnabled: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { ...r, content: r.content as { type: string; text: string; data: string; mimeType: string }[], data: r.structuredContent as Record<string, any> };
  };
  return { call, inbox, suppression };
}

describe("view_media", () => {
  const media = (mime: string, bytes: Uint8Array | string) => async (url: string) =>
    url.includes("lookaside") ? new Response(bytes as BodyInit) : json({ url: "https://lookaside.fbsbx.com/f", mime_type: mime });

  it("returns photos as images and text files as text", async () => {
    const photo = await (await connect({ fetchImpl: media("image/jpeg", new Uint8Array([1, 2, 3])) })).call("view_media", { media_id: "42" });
    expect(photo.content[0]).toEqual({ type: "image", mimeType: "image/jpeg", data: "AQID" });
    const note = await (await connect({ fetchImpl: media("text/plain; charset=utf-8", "olá") })).call("view_media", { media_id: "42" });
    expect(note.content[0].text).toBe("olá");
  });
  it("refuses what it can't show, files too large and hosts that aren't Meta's", async () => {
    const pdf = await (await connect({ fetchImpl: media("application/pdf", "x") })).call("view_media", { media_id: "42" });
    expect(pdf.isError).toBe(true);
    const big = await (await connect({ fetchImpl: media("image/png", new Uint8Array(4_000_000)) })).call("view_media", { media_id: "42" });
    expect(big.content[0].text).toMatch(/larger than/);
    const evil = await (await connect({ fetchImpl: async () => json({ url: "https://evil.example/f", mime_type: "image/png" }) })).call("view_media", { media_id: "42" });
    expect(evil.content[0].text).toMatch(/Refusing/);
  });
});

describe("wait_for_reply", () => {
  const nothing = async () => json({});
  it("returns as soon as the contact writes, under either spelling", async () => {
    const { call, inbox } = await connect({ fetchImpl: nothing });
    setTimeout(() => inbox.add([msg(SHORT, "sim!")]), 100);
    const r = await call("wait_for_reply", { from: LONG, timeout_seconds: 5 });
    expect(r.data).toMatchObject({ replied: true, messages: [{ text: "sim!" }], window: { open: true } });
  });
  it("finds a reply that came before the call, and gives up on time", async () => {
    const { call, inbox } = await connect({ fetchImpl: nothing });
    inbox.add([msg(SHORT, "earlier", Date.now() - 60_000)]);
    expect((await call("wait_for_reply", { from: SHORT, since: new Date(Date.now() - 90_000).toISOString() })).data.replied).toBe(true);
    expect((await call("wait_for_reply", { from: SHORT, timeout_seconds: 1 })).data.replied).toBe(false);
  });
  it("after_message_id does not repeat a message from the same second", async () => {
    const { call, inbox } = await connect({ fetchImpl: nothing });
    const second = Math.floor(Date.now() / 1000) * 1000; // `since` ties here, only the cursor can tell them apart
    const seen = msg(SHORT, "already seen", second);
    inbox.add([seen]);
    setTimeout(() => inbox.add([msg(SHORT, "the reply", second)]), 100);
    const r = await call("wait_for_reply", { from: SHORT, after_message_id: seen.id, timeout_seconds: 5 });
    expect(r.data.messages).toEqual([expect.objectContaining({ text: "the reply" })]);
  });
  it("a send's id works as cursor once its status arrives, and a same-second leftover can't sneak in before that", async () => {
    const { call, inbox } = await connect({ fetchImpl: nothing });
    inbox.add([msg(SHORT, "old", Math.floor(Date.now() / 1000) * 1000)]); // passes the whole-second clock, only the snapshot stops it
    expect((await call("wait_for_reply", { from: SHORT, after_message_id: "wamid.unknown", timeout_seconds: 1 })).data.replied).toBe(false);
    inbox.add([{ type: "status", id: "wamid.out", recipient: SHORT, status: "sent", error: null, timestamp: Date.now() }]);
    setTimeout(() => inbox.add([msg(SHORT, "got it!")]), 100);
    const r = await call("wait_for_reply", { from: SHORT, after_message_id: "wamid.out", timeout_seconds: 5 });
    expect(r.data).toMatchObject({ replied: true, messages: [{ text: "got it!" }] });
  });
});

describe("add_opt_out", () => {
  it("blocks the person under every identity, and rejects garbage", async () => {
    const { call, inbox, suppression } = await connect({ fetchImpl: async () => json({}) });
    inbox.add([msg(SHORT, "oi", Date.now(), { userId: USER })]);
    await call("add_opt_out", { phone: LONG });
    expect([suppression.has(USER), suppression.has(SHORT)]).toEqual([true, true]);
    expect((await call("add_opt_out", { phone: "abc" })).isError).toBe(true);
  });
});

describe("demo mode", () => {
  it("ignores the real account, its files and its port", () => {
    const c = loadConfig({ ...env, WHATSAPP_DEMO: "1", WHATSAPP_INBOX_FILE: "/x", WHATSAPP_WEBHOOK_PORT: "80", WHATSAPP_APP_SECRET: "s" });
    expect(c).toMatchObject({ demo: true, accessToken: "demo", inboxFile: null, webhook: { port: null, appSecret: null } });
  });
  it("plays the whole story: photo, reply, closed window, template, STOP", async () => {
    const inbox = new Inbox();
    const suppression = new SuppressionList();
    const { fetchImpl } = createDemo(inbox, createOptOutHandler(suppression, isOptOutMessage), { replyMs: 30 });
    const config = loadConfig({ WHATSAPP_DEMO: "1" });
    const wa = createWhatsApp(config, { fetchImpl, suppression });
    const { ana, leo, giulia, marco } = DEMO_CONTACTS;

    expect(inbox.conversations()).toHaveLength(4);
    const photo = inbox.messages({ from: ana.from }).find((m) => m.mediaId)!;
    expect((await wa.downloadMedia(photo.mediaId!, 1e6)).bytes.subarray(1, 4).toString()).toBe("PNG");

    const sent = await wa.sendButtons(leo.from, "Friday?", [{ title: "16:00" }, { title: "17:00" }]);
    await wait(80);
    expect(inbox.messages({ from: leo.from, limit: 1 })[0]).toMatchObject({ kind: "interactive", text: "16:00", replyTo: sent.messageId });
    expect(inbox.status(sent.messageId!).map((s) => s.status)).toEqual(["sent", "delivered", "read"]);

    await expect(wa.sendText(giulia.from, "Ciao")).rejects.toMatchObject({ code: 131047 });
    await wa.sendTemplate(giulia.from, "promemoria_appuntamento", "it", { bodyParams: ["Giulia", "domani"] });
    await expect(wa.sendTemplate(giulia.from, "summer_offer", "en_US", { bodyParams: ["Giulia"] })).rejects.toThrow(/PENDING/);

    await wa.sendText(marco.from, "20 EUR");
    await wait(80);
    await expect(wa.sendText(marco.from, "Shall I book?")).rejects.toThrow(/opted out/);
  });
  it("draws a valid picture", () => {
    expect(demoPhoto(4, 4).subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });
});

describe("doctor", () => {
  const healthy = async (url: string) => {
    if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_messaging", "whatsapp_business_management"] } });
    if (url.includes("message_templates")) return json({ data: [{ name: "a", language: "it", status: "APPROVED" }] });
    if (url.includes("subscribed_apps")) return json({ data: [{}] });
    return json({ display_phone_number: "+39 333", verified_name: "Studio", quality_rating: "GREEN" });
  };
  it("passes a healthy setup and never prints the token", async () => {
    const checks = await runDoctor({ ...env, WHATSAPP_WEBHOOK_PORT: "1", WHATSAPP_APP_SECRET: "app-secret", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "v", WHATSAPP_OPTOUT_FILE: tmp("o") }, healthy);
    expect(checks.filter((c) => c.state === "fail" || c.state === "warn")).toEqual([]);
    const out = formatDoctor(checks);
    expect(out).toContain("Everything is ready.");
    expect(out).not.toMatch(/tok-secret|app-secret/);
  });
  it("explains the usual mistakes", async () => {
    expect((await runDoctor({}))[0]).toMatchObject({ state: "fail" });
    const broken = await runDoctor({ ...env, WHATSAPP_WEBHOOK_PORT: "1" }, async (url) =>
      url.includes("subscribed_apps") ? json({ data: [] }) : json({ error: { code: 190, message: "expired" } }, 401));
    const failed = broken.filter((c) => c.state === "fail").map((c) => c.label);
    expect(failed).toEqual(["Token and phone number", "Templates", "Inbox", "Meta delivers events"]);
    expect(formatDoctor(broken)).toContain("Generate a new one");
  });
});

describe("command line", () => {
  const run = (args: string[], extra: Record<string, string> = {}) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const p = spawn(process.execPath, ["--import", "tsx", "src/index.ts", ...args], { env: { PATH: process.env.PATH!, ...extra } });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", (code) => done({ code, out }));
    });
  it("prints version and help, and doctor fails without settings", async () => {
    const [version, help, doctor] = await Promise.all([run(["--version"]), run(["--help"]), run(["doctor"])]);
    expect(version.out.trim()).toBe(JSON.parse(readFileSync("package.json", "utf8")).version);
    expect(help.out).toContain("--demo");
    expect(doctor).toMatchObject({ code: 1, out: expect.stringContaining("WHATSAPP_ACCESS_TOKEN") });
  }, 20_000);
  it("--demo works end to end over stdio with no settings at all", async () => {
    const client = new Client({ name: "c", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "src/index.ts", "--demo"], stderr: "ignore" }));
    expect(client.getInstructions()).toContain("DEMO MODE IS ON");
    const sent = await client.callTool({ name: "send_text", arguments: { to: "+55 11 90000-0001", body: "Dá sim!" } });
    const { sentAt } = sent.structuredContent as { sentAt: string };
    const r = await client.callTool({ name: "wait_for_reply", arguments: { from: "5511900000001", since: sentAt, timeout_seconds: 10 } });
    expect(r.structuredContent).toMatchObject({ replied: true });
    await client.close();
  }, 20_000);
  it("a STOP saved in the inbox still blocks after a restart without an opt-out file", async () => {
    const inbox = tmp("inbox.jsonl");
    appendFileSync(inbox, `${JSON.stringify(msg(SHORT, "stop"))}\n`);
    const client = new Client({ name: "c", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "src/index.ts"], stderr: "ignore", env: { ...env, WHATSAPP_INBOX_FILE: inbox, WHATSAPP_DRY_RUN: "1", PATH: process.env.PATH! } }));
    const r = await client.callTool({ name: "send_text", arguments: { to: LONG, body: "oi" } });
    expect(r.isError).toBe(true);
    await client.close();
  }, 20_000);
});
