import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { Inbox } from "../src/inbox.js";
import { isOptOutMessage, SuppressionList } from "../src/optout.js";
import { registerPrompts, registerResources } from "../src/resources.js";
import { registerTools } from "../src/tools.js";
import { createWebhookHandler } from "../src/webhook.js";
import { createWhatsApp } from "../src/whatsapp.js";

const env = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "999", WHATSAPP_APP_SECRET: "sec", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "vt" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

function graphFake(url: string) {
  if (url.includes("message_templates")) {
    return json({ data: [{ name: "hello_world", language: "en_US", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hello" }] }] });
  }
  if (url.endsWith("/messages")) return json({ messages: [{ id: "wamid.OK" }] });
  if (url.includes("/123?fields")) return json({ display_phone_number: "+55 75 0000", quality_rating: "GREEN" });
  if (url.includes("/media1")) return json({ url: "https://lookaside/x", mime_type: "image/jpeg" });
  return json({ error: { code: 100, message: "bad" } }, 400);
}

async function setup(extra: Record<string, string> = {}) {
  const config = loadConfig({ ...env, ...extra });
  const inbox = new Inbox();
  const suppression = new SuppressionList();
  const wa = createWhatsApp(config, { fetchImpl: async (url) => graphFake(url), suppression });
  const ctx = { wa, inbox, suppression, webhookEnabled: true };
  const server = new McpServer({ name: "t", version: "0" });
  registerTools(server, ctx);
  registerResources(server, ctx);
  registerPrompts(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, inbox, suppression, config };
}

const text = (r: { content?: unknown }) => (r.content as { text: string }[])[0].text;

describe("MCP surface", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it("exposes 20 tools with annotations, 3 resources and 3 prompts", async () => {
    const { tools } = await ctx.client.listTools();
    expect(tools).toHaveLength(20);
    expect(tools.find((t) => t.name === "delete_template")?.annotations?.destructiveHint).toBe(true);
    expect((await ctx.client.listResources()).resources.map((r) => r.uri).sort()).toEqual([
      "whatsapp://conversations",
      "whatsapp://phone",
      "whatsapp://templates",
    ]);
    expect((await ctx.client.listPrompts()).prompts.map((p) => p.name).sort()).toEqual(["appointment_reminder", "inbox_digest", "reply_to_customer"]);
  });

  it("sends through tools and returns structured content", async () => {
    const r = await ctx.client.callTool({ name: "send_template", arguments: { to: "+5575999990000", name: "hello_world", language: "en_US" } });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ messageId: "wamid.OK", to: "5575999990000" });
    const list = await ctx.client.callTool({ name: "list_templates", arguments: {} });
    expect((list.structuredContent as { items: unknown[] }).items).toHaveLength(1);
    for (const [name, args] of [
      ["send_media", { to: "5575999990000", type: "image", link: "https://x.com/a.jpg", caption: "c" }],
      ["send_buttons", { to: "5575999990000", body: "b", buttons: [{ title: "Yes" }] }],
      ["send_list", { to: "5575999990000", body: "b", button_text: "Open", sections: [{ rows: [{ title: "A" }] }] }],
      ["send_location", { to: "5575999990000", latitude: 1, longitude: 2 }],
      ["send_reaction", { to: "5575999990000", message_id: "m", emoji: "👍" }],
      ["mark_as_read", { message_id: "m", typing_indicator: true }],
      ["get_phone_info", {}],
      ["get_media", { media_id: "media1" }],
      ["server_status", {}],
    ] as const) {
      const res = await ctx.client.callTool({ name, arguments: args });
      expect(res.isError, `${name}: ${text(res)}`).toBeFalsy();
    }
  });

  it("warns when the 24h window is closed and maps API errors to hints", async () => {
    const r = await ctx.client.callTool({ name: "send_text", arguments: { to: "5575999990000", body: "hi" } });
    expect(text(r)).toMatch(/send_template/);
    const bad = await ctx.client.callTool({ name: "create_template", arguments: { name: "x_y", language: "pt_BR", category: "UTILITY", body: "Oi {{1}}" } });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/example_values/);
  });

  it("opt-out tools block further sends", async () => {
    await ctx.client.callTool({ name: "add_opt_out", arguments: { phone: "+55 75 99999-0000" } });
    const r = await ctx.client.callTool({ name: "send_text", arguments: { to: "5575999990000", body: "hi" } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/opted out/);
    const l = await ctx.client.callTool({ name: "list_opt_outs", arguments: {} });
    expect((l.structuredContent as { items: unknown[] }).items).toHaveLength(1);
  });

  it("reads resources and renders prompts", async () => {
    const res = await ctx.client.readResource({ uri: "whatsapp://templates" });
    expect((res.contents[0] as { text: string }).text).toContain("hello_world");
    const p = await ctx.client.getPrompt({ name: "reply_to_customer", arguments: { phone: "+5575999990000", goal: "confirm" } });
    expect(JSON.stringify(p.messages)).toContain("wait for my confirmation");
  });
});

describe("webhook handler end-to-end", () => {
  it("verifies, stores, and auto-blocks STOP replies", async () => {
    const config = loadConfig(env);
    const inbox = new Inbox();
    const suppression = new SuppressionList();
    const handler = createWebhookHandler(config, inbox, (events) => {
      for (const e of events) if (e.type === "message" && isOptOutMessage(e.text)) suppression.add(e.from, "stop");
    });
    const server = createServer(handler).listen(0);
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}/webhook`;
    try {
      expect(await (await fetch(`${base}?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42`)).text()).toBe("42");
      expect((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42`)).status).toBe(403);
      const body = JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { messages: [{ id: "w1", from: "5575999990000", timestamp: "1", type: "text", text: { body: "PARAR" } }] } }] }] });
      const sig = `sha256=${createHmac("sha256", "sec").update(body).digest("hex")}`;
      expect((await fetch(base, { method: "POST", body, headers: { "x-hub-signature-256": "sha256=bad" } })).status).toBe(401);
      expect((await fetch(base, { method: "POST", body, headers: { "x-hub-signature-256": sig } })).status).toBe(200);
      expect(inbox.messages()).toHaveLength(1);
      expect(suppression.has("5575999990000")).toBe(true);
      expect((await fetch(base, { method: "PUT" })).status).toBe(405);
    } finally {
      server.close();
    }
  });
});
