import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/config.js";
import { GraphApiError, hintFor } from "../src/graph.js";
import { SendGuard } from "../src/guard.js";
import { Inbox } from "../src/inbox.js";
import { toE164Digits } from "../src/phone.js";
import { parseWebhook, verifySignature } from "../src/webhook.js";
import { createWhatsApp } from "../src/whatsapp.js";

const baseEnv = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "999" };

function config(extra: Record<string, string> = {}): Config {
  return loadConfig({ ...baseEnv, ...extra });
}

function fakeFetch(reply: unknown = { messages: [{ id: "wamid.X" }] }, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } });
  };
  return { fn, calls, body: (i = 0) => JSON.parse(String(calls[i].init?.body)) };
}

describe("config", () => {
  it("requires token and phone number id", () => {
    expect(() => loadConfig({})).toThrow(/WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID/);
  });
  it("parses allowlist and defaults", () => {
    const c = config({ WHATSAPP_ALLOWED_RECIPIENTS: "+55 75 99999-0000, 39 333 1234567" });
    expect(c.allowedRecipients).toEqual(["5575999990000", "393331234567"]);
    expect(c.graphVersion).toBe("v27.0");
    expect(c.maxPerMinute).toBe(20);
    expect(c.dryRun).toBe(false);
  });
});

describe("phone", () => {
  it("normalizes international numbers", () => {
    expect(toE164Digits("+55 (75) 99999-0000")).toBe("5575999990000");
    expect(toE164Digits("0041791234567")).toBe("41791234567");
  });
  it("rejects garbage", () => {
    expect(() => toE164Digits("abc")).toThrow();
  });
});

describe("send", () => {
  it("sends text with the Cloud API payload", async () => {
    const f = fakeFetch();
    const wa = createWhatsApp(config(), f.fn);
    const r = await wa.sendText("+55 75 99999-0000", "Olá *mundo*", { replyTo: "wamid.PREV" });
    expect(r.messageId).toBe("wamid.X");
    expect(f.calls[0].url).toBe("https://graph.facebook.com/v27.0/123/messages");
    expect(new Headers(f.calls[0].init?.headers).get("authorization")).toBe("Bearer tok");
    expect(f.body()).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "5575999990000",
      type: "text",
      text: { body: "Olá *mundo*", preview_url: false },
      context: { message_id: "wamid.PREV" },
    });
  });

  it("builds template components from body params", async () => {
    const f = fakeFetch();
    await createWhatsApp(config({ WHATSAPP_VALIDATE_TEMPLATES: "false" }), f.fn).sendTemplate("5575999990000", "lembrete", "pt_BR", { bodyParams: ["Ana", "14h"] });
    expect(f.body().template).toEqual({
      name: "lembrete",
      language: { code: "pt_BR" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }, { type: "text", text: "14h" }] }],
    });
  });

  it("dry run returns the payload without calling Meta", async () => {
    const f = fakeFetch();
    const r = await createWhatsApp(config({ WHATSAPP_DRY_RUN: "true" }), f.fn).sendText("5575999990000", "oi");
    expect(r.dryRun).toBe(true);
    expect(r.payload?.type).toBe("text");
    expect(f.calls).toHaveLength(0);
  });

  it("blocks recipients outside the allowlist", async () => {
    const f = fakeFetch();
    const wa = createWhatsApp(config({ WHATSAPP_ALLOWED_RECIPIENTS: "5575999990000" }), f.fn);
    await expect(wa.sendText("5511988887777", "oi")).rejects.toThrow(/not in WHATSAPP_ALLOWED_RECIPIENTS/);
    expect(f.calls).toHaveLength(0);
  });

  it("validates buttons, lists and media", async () => {
    const wa = createWhatsApp(config(), fakeFetch().fn);
    await expect(wa.sendButtons("5575999990000", "x", [])).rejects.toThrow(/between 1 and 3/);
    await expect(wa.sendList("5575999990000", "x", "Ver", [{ rows: [] }])).rejects.toThrow(/between 1 and 10/);
    await expect(wa.sendMedia("5575999990000", "image", {})).rejects.toThrow(/exactly one/);
    await expect(wa.sendMedia("5575999990000", "image", { link: "http://x" })).rejects.toThrow(/https/);
  });

  it("surfaces Graph API errors with a hint", async () => {
    const f = fakeFetch({ error: { message: "Re-engagement message", code: 131047 } }, 400);
    // 131047 is not retryable: exactly one call
    const err = await createWhatsApp(config(), f.fn).sendText("5575999990000", "oi").catch((e) => e);
    expect(err).toBeInstanceOf(GraphApiError);
    expect(err.code).toBe(131047);
    expect(hintFor(err.code)).toMatch(/template/);
  });
});

describe("templates", () => {
  it("lists templates and counts parameters", async () => {
    const f = fakeFetch({
      data: [{ id: "1", name: "lembrete", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Oi {{1}}, seu horário é {{2}}" }] }],
      paging: { cursors: { after: "a" } },
    });
    const list = await createWhatsApp(config(), f.fn).listTemplates({ status: "approved" });
    expect(list).toEqual([{ id: "1", name: "lembrete", language: "pt_BR", status: "APPROVED", category: "UTILITY", body: "Oi {{1}}, seu horário é {{2}}", parameterCount: 2 }]);
    expect(f.calls[0].url).toContain("/999/message_templates?");
    expect(f.calls[0].url).toContain("status=APPROVED");
  });

  it("requires examples for each placeholder", async () => {
    const wa = createWhatsApp(config(), fakeFetch({ id: "t1" }).fn);
    await expect(
      wa.createTemplate({ name: "oi", language: "pt_BR", category: "UTILITY", body: "Oi {{1}}" }),
    ).rejects.toThrow(/example_values/);
  });
});

describe("guard", () => {
  it("rate limits per minute", () => {
    let now = 0;
    const g = new SendGuard({ allowedRecipients: [], maxPerMinute: 2 }, () => now);
    g.check("1"); g.record();
    g.check("1"); g.record();
    expect(() => g.check("1")).toThrow(/Rate limit/);
    now = 61_000;
    expect(() => g.check("1")).not.toThrow();
  });
});

describe("webhook", () => {
  const payload = {
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              contacts: [{ wa_id: "5575999990000", profile: { name: "Ana" } }],
              messages: [
                { id: "wamid.1", from: "5575999990000", timestamp: "1766700000", type: "text", text: { body: "Quero agendar" } },
                { id: "wamid.2", from: "5575999990000", timestamp: "1766700060", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Amanhã 14h" } } },
                { id: "wamid.3", from: "5575999990000", timestamp: "1766700070", type: "image", image: { id: "media1", caption: "foto" } },
              ],
              statuses: [{ id: "wamid.OUT", status: "read", recipient_id: "5575999990000", timestamp: "1766700080" }],
            },
          },
        ],
      },
    ],
  };

  it("parses messages, replies, media and statuses", () => {
    const events = parseWebhook(payload);
    expect(events.map((e) => e.type)).toEqual(["message", "message", "message", "status"]);
    expect(events[0]).toMatchObject({ from: "5575999990000", name: "Ana", text: "Quero agendar", kind: "text" });
    expect(events[1]).toMatchObject({ text: "Amanhã 14h", kind: "interactive" });
    expect(events[2]).toMatchObject({ kind: "image", mediaId: "media1" });
    expect(events[3]).toMatchObject({ id: "wamid.OUT", status: "read" });
  });

  it("verifies Meta signatures", () => {
    const raw = JSON.stringify(payload);
    const sig = `sha256=${createHmac("sha256", "secret").update(raw).digest("hex")}`;
    expect(verifySignature(raw, sig, "secret")).toBe(true);
    expect(verifySignature(raw, sig, "other")).toBe(false);
    expect(verifySignature(raw, undefined, "secret")).toBe(false);
  });

  it("inbox dedupes retries and tracks the 24h window", () => {
    const inbox = new Inbox();
    inbox.add(parseWebhook(payload));
    inbox.add(parseWebhook(payload));
    expect(inbox.messages()).toHaveLength(3);
    expect(inbox.conversations()[0]).toMatchObject({ contact: "5575999990000", name: "Ana", count: 3 });
    expect(inbox.windowOpen("+55 75 99999-0000", 1766700070_000 + 60_000).open).toBe(true);
    expect(inbox.windowOpen("5575999990000", 1766700070_000 + 25 * 3600_000).open).toBe(false);
    expect(inbox.status("wamid.OUT")[0].status).toBe("read");
  });
});
