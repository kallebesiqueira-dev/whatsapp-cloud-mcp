import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createGraph, GraphApiError, isRetryable } from "../src/graph.js";
import { Inbox } from "../src/inbox.js";
import { createOptOutHandler, createOptOutMatcher, isOptOutMessage, SuppressionList } from "../src/optout.js";
import { createWhatsApp } from "../src/whatsapp.js";

const env = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "999" };
const cfg = (extra: Record<string, string> = {}) => loadConfig({ ...env, ...extra });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("sends are never retried when they may already have been delivered", () => {
  it("does not retry a POST after a timeout or 5xx, but retries throttling", async () => {
    expect(isRetryable(new GraphApiError("x", 0, null, null), "POST")).toBe(false);
    expect(isRetryable(new GraphApiError("x", 500, null, null), "POST")).toBe(false);
    expect(isRetryable(new GraphApiError("x", 400, 131000, null), "POST")).toBe(false);
    expect(isRetryable(new GraphApiError("x", 429, null, null), "POST")).toBe(true);
    expect(isRetryable(new GraphApiError("x", 400, 130429, null), "POST")).toBe(true);
    expect(isRetryable(new GraphApiError("x", 500, null, null), "GET")).toBe(true);

    let calls = 0;
    const wa = createWhatsApp(cfg(), { fetchImpl: async () => (calls++, json({}, 502)), graph: { sleep: async () => {} } });
    await expect(wa.sendText("5575999990000", "oi")).rejects.toMatchObject({ code: "uncertain_delivery" });
    expect(calls).toBe(1);
  });

  it("never sends the access token outside Meta's hosts", async () => {
    const seen: string[] = [];
    const graph = createGraph(cfg(), { fetchImpl: async (url) => (seen.push(url), json({ ok: 1 })) });
    await expect(graph("https://evil.example/steal")).rejects.toThrow(/outside Meta/);
    await expect(graph("me?x")).rejects.toThrow(/Invalid Graph path/);
    expect(seen).toHaveLength(0);
  });
});

describe("parallel sends", () => {
  it("sends one message when the agent fires the same call twice at once", async () => {
    let calls = 0;
    const wa = createWhatsApp(cfg(), {
      fetchImpl: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 20));
        return json({ messages: [{ id: "wamid.1" }] });
      },
    });
    const [a, b] = await Promise.all([wa.sendText("5575999990000", "oi"), wa.sendText("5575999990000", "oi")]);
    expect(calls).toBe(1);
    expect([a.duplicate, b.duplicate].filter(Boolean)).toHaveLength(1);
  });

  it("counts parallel sends against the per-minute limit", async () => {
    let calls = 0;
    const wa = createWhatsApp(cfg({ WHATSAPP_MAX_PER_MINUTE: "2" }), {
      fetchImpl: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 10));
        return json({ messages: [{ id: `wamid.${calls}` }] });
      },
    });
    const results = await Promise.allSettled(["a", "b", "c", "d"].map((t) => wa.sendText("5575999990000", t)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(calls).toBe(2);
  });

  it("gives the rate-limit slot back when a send fails", async () => {
    let fail = true;
    const wa = createWhatsApp(cfg({ WHATSAPP_MAX_PER_MINUTE: "1" }), {
      fetchImpl: async () => (fail ? ((fail = false), json({ error: { code: 131047, message: "window" } }, 400)) : json({ messages: [{ id: "w" }] })),
    });
    await expect(wa.sendText("5575999990000", "oi")).rejects.toBeInstanceOf(GraphApiError);
    await expect(wa.sendText("5575999990000", "oi")).resolves.toMatchObject({ messageId: "w" });
  });
});

describe("upload_media only fetches public https URLs", () => {
  const wa = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, ips: Record<string, string[]>) =>
    createWhatsApp(cfg(), { fetchImpl, resolveHost: async (h) => ips[h] ?? [] });

  it("refuses localhost, LAN, metadata and plain http", async () => {
    const fetched: string[] = [];
    const client = wa(async (u) => (fetched.push(u), new Response("x")), { "cdn.example": ["93.184.216.34"], "inside.example": ["10.0.0.5"] });
    await expect(client.uploadMediaFromUrl("http://cdn.example/a.png")).rejects.toThrow(/https/);
    await expect(client.uploadMediaFromUrl("https://127.0.0.1/a.png")).rejects.toThrow(/private/);
    await expect(client.uploadMediaFromUrl("https://169.254.169.254/latest")).rejects.toThrow(/private/);
    await expect(client.uploadMediaFromUrl("https://[::1]/a")).rejects.toThrow(/private/);
    await expect(client.uploadMediaFromUrl("https://inside.example/a.png")).rejects.toThrow(/private/);
    expect(fetched).toHaveLength(0);
  });

  it("checks every redirect hop", async () => {
    const client = wa(
      async (u) => (new URL(u).hostname === "cdn.example" ? new Response(null, { status: 302, headers: { location: "https://inside.example/x" } }) : new Response("x")),
      { "cdn.example": ["93.184.216.34"], "inside.example": ["192.168.1.10"] },
    );
    await expect(client.uploadMediaFromUrl("https://cdn.example/a.png")).rejects.toThrow(/private/);
  });

  it("uploads a public file", async () => {
    const urls: string[] = [];
    const client = wa(
      async (u) => (urls.push(u), new URL(u).hostname === "graph.facebook.com" ? json({ id: "777" }) : new Response("img", { headers: { "content-type": "image/png" } })),
      { "cdn.example": ["93.184.216.34"] },
    );
    await expect(client.uploadMediaFromUrl("https://cdn.example/a.png")).resolves.toEqual({ id: "777" });
    expect(urls[1]).toContain("/123/media");
  });

  it("rejects non-numeric media ids", async () => {
    const client = wa(async () => json({}), {});
    await expect(client.getMedia("123/../../me")).rejects.toThrow(/numeric/);
    await expect(client.sendMedia("5575999990000", "image", { mediaId: "x?y" })).rejects.toThrow(/numeric/);
  });
});

describe("opt-out does not fire on ordinary replies", () => {
  it("keeps 'Cancelar' (cancel the booking) as a normal reply", () => {
    for (const t of ["Cancelar", "cancel", "Annulla", "fim", "end"]) expect(isOptOutMessage(t)).toBe(false);
    for (const t of ["STOP", "Parar", "sair", "Não quero receber", "Disiscrivimi", "Darme de baja"]) expect(isOptOutMessage(t)).toBe(true);
    expect(createOptOutMatcher(["chega"])("Chega!")).toBe(true);
  });

  it("ignores button and list taps, even when titled Stop", () => {
    const list = new SuppressionList();
    const seen: string[] = [];
    const handle = createOptOutHandler(list, isOptOutMessage, (c) => seen.push(c));
    handle([{ type: "message", from: "5575999990000", kind: "interactive", text: "Stop", timestamp: 1 }]);
    expect(list.has("5575999990000")).toBe(false);
    handle([{ type: "message", from: "5575999990000", kind: "text", text: "stop", timestamp: 1 }]);
    handle([{ type: "message", from: "005575999990000", kind: "text", text: "stop", timestamp: 2 }]);
    expect(list.has("+55 75 99999-0000")).toBe(true);
    expect(seen).toEqual(["5575999990000"]);
  });
});

describe("long-running inbox", () => {
  it("forgets dedupe keys of events it no longer keeps", () => {
    const inbox = new Inbox();
    for (let i = 0; i < 5100; i++) inbox.add([{ type: "status", id: `w${i}`, recipient: "1", status: "sent", error: null, timestamp: i }]);
    const seen = (inbox as unknown as { seen: Set<string> }).seen;
    expect(seen.size).toBe(5000);
  });
});

describe("text limits", () => {
  it("never splits an emoji when clipping", async () => {
    let sent: { text?: { body: string } } = {};
    const wa = createWhatsApp(cfg(), { fetchImpl: async (_u, init) => ((sent = JSON.parse(String(init?.body))), json({ messages: [{ id: "w" }] })) });
    await wa.sendButtons("5575999990000", "b", [{ title: `${"a".repeat(19)}😀x` }]);
    const title = (sent as unknown as { interactive: { action: { buttons: { reply: { title: string } }[] } } }).interactive.action.buttons[0].reply.title;
    expect(Array.from(title)).toHaveLength(20);
    expect(title.endsWith("😀")).toBe(true);
  });
});
