import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { IdempotencyStore, UncertainDeliveryError } from "../src/idempotency.js";
import { createWhatsApp } from "../src/whatsapp.js";

const env = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123" };
const cfg = (extra: Record<string, string> = {}) => loadConfig({ ...env, WHATSAPP_DEDUPE_SECONDS: "0", ...extra });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const TO = "5575999990000";

describe("caller idempotency keys", () => {
  it("sends a keyed message once, across retries and a restart", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "idem-")), "keys.jsonl");
    let calls = 0;
    const fetchImpl = async () => json({ messages: [{ id: `wamid.${++calls}` }] });
    const a = createWhatsApp(cfg(), { fetchImpl, idempotency: new IdempotencyStore(file) });
    const first = await a.sendText(TO, "Seu pedido saiu", { idempotencyKey: "order-1001" });
    const retry = await a.sendText(TO, "Seu pedido saiu", { idempotencyKey: "order-1001" });
    expect(retry).toMatchObject({ messageId: first.messageId, duplicate: true });

    // A new process reads the same file and still refuses to send it again.
    const b = createWhatsApp(cfg(), { fetchImpl, idempotency: new IdempotencyStore(file) });
    expect(await b.sendText(TO, "Seu pedido saiu", { idempotencyKey: "order-1001" })).toMatchObject({ messageId: "wamid.1", duplicate: true });
    expect(calls).toBe(1);
  });

  it("refuses a key reused for a different message, and malformed keys", async () => {
    const wa = createWhatsApp(cfg(), { fetchImpl: async () => json({ messages: [{ id: "w" }] }) });
    await wa.sendText(TO, "A", { idempotencyKey: "task-abc-1" });
    await expect(wa.sendText(TO, "B", { idempotencyKey: "task-abc-1" })).rejects.toThrow(/different message/);
    await expect(wa.sendText(TO, "C", { idempotencyKey: "short" })).rejects.toThrow(/8–128/);
  });

  it("parallel calls with the same key send once", async () => {
    let calls = 0;
    const wa = createWhatsApp(cfg(), {
      fetchImpl: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 15));
        return json({ messages: [{ id: "w1" }] });
      },
    });
    const r = await Promise.all([1, 2, 3].map(() => wa.sendText(TO, "oi", { idempotencyKey: "same-key-123" })));
    expect(calls).toBe(1);
    expect(r.filter((x) => x.duplicate)).toHaveLength(2);
  });

  it("a definite failure frees the key so a fixed retry can go out", async () => {
    let n = 0;
    const wa = createWhatsApp(cfg(), {
      fetchImpl: async () => (++n === 1 ? json({ error: { code: 131047, message: "window" } }, 400) : json({ messages: [{ id: "w2" }] })),
    });
    await expect(wa.sendText(TO, "oi", { idempotencyKey: "retry-key-1" })).rejects.toThrow(/window/);
    await expect(wa.sendText(TO, "oi", { idempotencyKey: "retry-key-1" })).resolves.toMatchObject({ messageId: "w2" });
  });
});

describe("uncertain deliveries", () => {
  it("blocks a manual retry after a timeout until confirm_resend", async () => {
    let n = 0;
    const wa = createWhatsApp(cfg(), {
      fetchImpl: async () => (++n === 1 ? json({}, 504) : json({ messages: [{ id: "w-second" }] })),
      graph: { sleep: async () => {} },
    });
    const first = wa.sendText(TO, "Lembrete: amanhã 14h");
    await expect(first).rejects.toBeInstanceOf(UncertainDeliveryError);
    await expect(first).rejects.toThrow(/may already have delivered/);
    await expect(wa.sendText(TO, "Lembrete: amanhã 14h")).rejects.toThrow(/confirm_resend/);
    expect(n).toBe(1);
    await expect(wa.sendText(TO, "Lembrete: amanhã 14h", { confirmResend: true })).resolves.toMatchObject({ messageId: "w-second" });
    expect(n).toBe(2);
    // the doubt is cleared once it went out
    await expect(wa.sendText(TO, "Lembrete: amanhã 14h")).resolves.toBeTruthy();
  });

  it("network errors count as uncertain; the block expires", async () => {
    let now = 0;
    let n = 0;
    const wa = createWhatsApp(cfg({ WHATSAPP_UNCERTAIN_MINUTES: "15" }), {
      now: () => now,
      fetchImpl: async () => {
        if (++n === 1) throw new Error("socket hang up");
        return json({ messages: [{ id: "w" }] });
      },
    });
    await expect(wa.sendText(TO, "oi")).rejects.toBeInstanceOf(UncertainDeliveryError);
    await expect(wa.sendText(TO, "oi")).rejects.toBeInstanceOf(UncertainDeliveryError);
    now = 16 * 60_000;
    await expect(wa.sendText(TO, "oi")).resolves.toMatchObject({ messageId: "w" });
  });

  it("a keyed send that timed out stays uncertain under its key", async () => {
    let n = 0;
    const wa = createWhatsApp(cfg({ WHATSAPP_UNCERTAIN_MINUTES: "0" }), {
      fetchImpl: async () => (++n === 1 ? json({}, 500) : json({ messages: [{ id: "w" }] })),
    });
    await expect(wa.sendText(TO, "oi", { idempotencyKey: "pending-42-x" })).rejects.toBeInstanceOf(UncertainDeliveryError);
    await expect(wa.sendText(TO, "oi", { idempotencyKey: "pending-42-x" })).rejects.toThrow(/confirm_resend/);
    await expect(wa.sendText(TO, "oi", { idempotencyKey: "pending-42-x", confirmResend: true })).resolves.toMatchObject({ messageId: "w" });
    expect(n).toBe(2);
  });

  it("business errors are not uncertain", async () => {
    let n = 0;
    const wa = createWhatsApp(cfg(), { fetchImpl: async () => (++n, json({ error: { code: 131026, message: "undeliverable" } }, 400)) });
    await expect(wa.sendText(TO, "oi")).rejects.not.toBeInstanceOf(UncertainDeliveryError);
    await expect(wa.sendText(TO, "oi")).rejects.toThrow(/undeliverable/);
    expect(n).toBe(2);
  });
});

describe("store", () => {
  it("expires entries and compacts the file on start", () => {
    const file = join(mkdtempSync(join(tmpdir(), "idem-")), "k.jsonl");
    let now = 0;
    const s = new IdempotencyStore(file, () => now);
    s.set({ key: "k:a", state: "sent", fingerprint: "f", messageId: "w", to: TO, expiresAt: 1000 });
    s.set({ key: "k:b", state: "sent", fingerprint: "f", messageId: "w", to: TO, expiresAt: 5000 });
    s.delete("k:b");
    now = 2000;
    expect(new IdempotencyStore(file, () => now).size()).toBe(0);
  });
});
