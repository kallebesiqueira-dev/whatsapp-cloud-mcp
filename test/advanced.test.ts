import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AuditLog } from "../src/audit.js";
import { loadConfig } from "../src/config.js";
import { createGraph, GraphApiError } from "../src/graph.js";
import { isOptOutMessage, SuppressionList } from "../src/optout.js";
import { createWhatsApp } from "../src/whatsapp.js";

const env = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "999" };
const cfg = (extra: Record<string, string> = {}) => loadConfig({ ...env, ...extra });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("retries", () => {
  it("retries 429/5xx and throttling codes with backoff, then succeeds", async () => {
    const replies = [json({}, 503), json({ error: { code: 130429, message: "throttled" } }, 400, { "retry-after": "2" }), json({ ok: 1 })];
    const sleeps: number[] = [];
    const graph = createGraph(cfg(), { fetchImpl: async () => replies.shift()!, sleep: async (ms) => void sleeps.push(ms), baseDelayMs: 100 });
    await expect(graph("/x")).resolves.toEqual({ ok: 1 });
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(100);
    expect(sleeps[1]).toBe(2000); // honors Retry-After
  });

  it("does not retry business errors", async () => {
    let calls = 0;
    const graph = createGraph(cfg(), { fetchImpl: async () => (calls++, json({ error: { code: 131047, message: "window" } }, 400)), sleep: async () => {} });
    await expect(graph("/x")).rejects.toBeInstanceOf(GraphApiError);
    expect(calls).toBe(1);
  });

  it("gives up after maxAttempts", async () => {
    let calls = 0;
    const graph = createGraph(cfg(), { fetchImpl: async () => (calls++, json({}, 500)), sleep: async () => {}, maxAttempts: 3 });
    await expect(graph("/x")).rejects.toMatchObject({ status: 500 });
    expect(calls).toBe(3);
  });
});

describe("idempotency", () => {
  it("returns the first result for an identical send inside the window", async () => {
    let calls = 0;
    let now = 0;
    const wa = createWhatsApp(cfg(), { fetchImpl: async () => json({ messages: [{ id: `wamid.${++calls}` }] }), now: () => now });
    const a = await wa.sendText("5575999990000", "oi");
    const b = await wa.sendText("5575999990000", "oi");
    expect(b).toMatchObject({ messageId: a.messageId, duplicate: true });
    expect(calls).toBe(1);
    await wa.sendText("5575999990000", "outra coisa");
    now = 61_000;
    await wa.sendText("5575999990000", "oi");
    expect(calls).toBe(3);
  });
});

describe("opt-out", () => {
  it("detects stop keywords in several languages, as whole messages only", () => {
    for (const t of ["STOP", "Parar!", "sair", "Não quero receber", "BASTA", "darme de baja", "Arrêter"]) expect(isOptOutMessage(t)).toBe(true);
    for (const t of ["não pare de mandar", "stop by tomorrow?", "quero sair às 14h", "Não quero"]) expect(isOptOutMessage(t)).toBe(false);
  });

  it("blocks sends to opted-out contacts and persists the list", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wa-"));
    const file = join(dir, "optout.jsonl");
    const list = new SuppressionList(file);
    list.add("+55 75 99999-0000", "replied STOP");
    let calls = 0;
    const wa = createWhatsApp(cfg(), { fetchImpl: async () => (calls++, json({ messages: [{ id: "x" }] })), suppression: list });
    await expect(wa.sendTemplate("5575999990000", "x", "pt_BR")).rejects.toThrow(/opted out/);
    expect(calls).toBe(0);
    expect(new SuppressionList(file).has("5575999990000")).toBe(true);
  });
});

describe("template validation", () => {
  const templates = {
    data: [
      { name: "lembrete", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Oi {{1}}, seu horário é {{2}}" }] },
      { name: "promo", language: "pt_BR", status: "PENDING", category: "MARKETING", components: [{ type: "BODY", text: "Promo" }] },
    ],
  };
  const make = () => {
    const sent: string[] = [];
    const wa = createWhatsApp(cfg(), {
      fetchImpl: async (url, init) => {
        if (url.includes("message_templates")) return json(templates);
        sent.push(String(init?.body));
        return json({ messages: [{ id: "ok" }] });
      },
    });
    return { wa, sent };
  };

  it("catches wrong names, languages, statuses and parameter counts before sending", async () => {
    const { wa, sent } = make();
    await expect(wa.sendTemplate("5575999990000", "lembret", "pt_BR")).rejects.toThrow(/Did you mean: lembrete/);
    await expect(wa.sendTemplate("5575999990000", "lembrete", "en_US")).rejects.toThrow(/Available: pt_BR/);
    await expect(wa.sendTemplate("5575999990000", "promo", "pt_BR")).rejects.toThrow(/PENDING/);
    await expect(wa.sendTemplate("5575999990000", "lembrete", "pt_BR", { bodyParams: ["Ana"] })).rejects.toThrow(/expects 2/);
    expect(sent).toHaveLength(0);
    await wa.sendTemplate("5575999990000", "lembrete", "pt_BR", { bodyParams: ["Ana", "14h"] });
    expect(sent).toHaveLength(1);
  });
});

describe("audit log", () => {
  it("records outcomes without message bodies", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "wa-")), "audit.jsonl");
    const wa = createWhatsApp(cfg({ WHATSAPP_ALLOWED_RECIPIENTS: "5575999990000" }), {
      fetchImpl: async () => json({ messages: [{ id: "wamid.1" }] }),
      audit: new AuditLog(file),
    });
    await wa.sendText("5575999990000", "segredo do cliente");
    await wa.sendText("5511900000000", "oi").catch(() => {});
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.map((l) => l.outcome)).toEqual(["sent", "blocked"]);
    expect(readFileSync(file, "utf8")).not.toContain("segredo");
  });
});

describe("HTTP transport", () => {
  it("serves MCP over Streamable HTTP with bearer auth", async () => {
    const port = 39000 + Math.floor(Math.random() * 1000);
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      env: { ...process.env, ...env, WHATSAPP_DRY_RUN: "1", MCP_TRANSPORT: "http", MCP_HTTP_PORT: String(port), MCP_HTTP_AUTH_TOKEN: "s3cret" },
      stdio: ["ignore", "ignore", "pipe"],
    });
    try {
      await new Promise<void>((resolve, reject) => {
        child.stderr.on("data", (d) => String(d).includes("ready") && resolve());
        child.on("exit", (c) => reject(new Error(`exited ${c}`)));
        setTimeout(() => reject(new Error("timeout")), 15_000);
      });
      const base = `http://127.0.0.1:${port}`;
      expect((await fetch(`${base}/healthz`)).status).toBe(200);
      const rpc = (body: unknown, token = "s3cret") =>
        fetch(`${base}/mcp`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
          body: JSON.stringify(body),
        });
      expect((await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "wrong")).status).toBe(401);
      const res = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("send_template");
      expect(text).toContain("server_status");
    } finally {
      child.kill();
    }
  }, 30_000);
});
