import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { AuditLog } from "./audit.js";
import type { Config } from "./config.js";
import { createGraph, GraphApiError, type FetchLike, type GraphOptions } from "./graph.js";
import { SendGuard } from "./guard.js";
import { IdempotencyStore, UncertainDeliveryError } from "./idempotency.js";
import { SuppressionList } from "./optout.js";
import { contactKey, isUserId, toRecipient } from "./phone.js";

export type MediaKind = "image" | "video" | "audio" | "document" | "sticker";

export interface SendResult {
  messageId: string | null;
  to: string;
  dryRun: boolean;
  /** When it was accepted (ISO 8601). Pass it to wait_for_reply as `since`. */
  sentAt?: string;
  /** True when an identical message to the same number was already sent moments ago. */
  duplicate?: boolean;
  payload?: Record<string, unknown>;
}

export interface WhatsAppDeps {
  fetchImpl?: FetchLike;
  graph?: Omit<GraphOptions, "fetchImpl">;
  suppression?: SuppressionList;
  audit?: AuditLog;
  now?: () => number;
  /** DNS resolver used to keep upload_media away from private networks (tests override it). */
  resolveHost?: HostResolver;
  idempotency?: IdempotencyStore;
}

/** Options every send method accepts. */
export interface SendOptions {
  /**
   * Caller-chosen key (8–128 chars). The same key always means the same message:
   * it is sent at most once while the key is remembered, across retries and restarts.
   */
  idempotencyKey?: string;
  /** Send even though an earlier attempt of this message may already have been delivered. */
  confirmResend?: boolean;
}

/** A failure after which Meta may still have delivered the message. */
function mayHaveBeenDelivered(error: unknown): boolean {
  if (!(error instanceof GraphApiError)) return false;
  return error.status === 0 || error.status >= 500 || (error.code != null && [1, 2, 131000].includes(error.code));
}

export interface Template {
  id: string | null;
  name: string;
  language: string;
  status: string;
  category: string;
  body: string;
  parameterCount: number;
}

export interface ButtonInput {
  id?: string;
  title: string;
}

export interface ListSectionInput {
  title?: string;
  rows: { id?: string; title: string; description?: string }[];
}

function countPlaceholders(text: string): number {
  const found = new Set(Array.from(text.matchAll(/\{\{\s*([\w]+)\s*\}\}/g), (m) => m[1]));
  return found.size;
}

/** Cuts on code points, so an emoji at the limit is dropped whole instead of being split in half. */
function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") : text;
}

/** Graph object ids are numeric; anything else would let a caller reach other Graph endpoints. */
function graphId(value: string, label: string): string {
  const id = value.trim();
  if (!/^\d{1,30}$/.test(id)) throw new Error(`${label} must be a numeric id, got "${value}".`);
  return id;
}

/** Largest file the Cloud API accepts (documents: 100 MB). */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  );
}

export type HostResolver = (host: string) => Promise<string[]>;
const defaultResolver: HostResolver = async (host) => (await lookup(host, { all: true })).map((r) => r.address);

/** Only public https URLs may be fetched for upload: no localhost, LAN or cloud metadata endpoints. */
async function assertPublicUrl(raw: string, resolve: HostResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`"${raw}" is not a valid URL.`);
  }
  if (url.protocol !== "https:") throw new Error("Only public https URLs can be uploaded.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => []);
  if (addresses.length === 0) throw new Error(`Could not resolve ${host}.`);
  if (addresses.some(isPrivateAddress)) throw new Error(`${host} points to a private or local address; only public URLs can be uploaded.`);
  return url;
}

export function createWhatsApp(config: Config, depsOrFetch: WhatsAppDeps | FetchLike = {}) {
  const deps: WhatsAppDeps = typeof depsOrFetch === "function" ? { fetchImpl: depsOrFetch } : depsOrFetch;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const graph = createGraph(config, { ...deps.graph, fetchImpl });
  const suppression = deps.suppression ?? new SuppressionList();
  const audit = deps.audit ?? new AuditLog(null);
  const guard = new SendGuard(config, now, suppression);
  const recent = new Map<string, { at: number; result: Promise<SendResult> }>();
  const resolveHost = deps.resolveHost ?? defaultResolver;
  const store = deps.idempotency ?? new IdempotencyStore(null, now);
  const inflight = new Map<string, Promise<SendResult>>();
  const keyTtl = config.idempotencyHours * 3600_000;
  const uncertainTtl = config.uncertainMinutes * 60_000;

  function fingerprint(payload: Record<string, unknown>): string {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  async function send(
    toInput: string,
    type: string,
    content: Record<string, unknown>,
    context?: string,
    opts: SendOptions = {},
  ): Promise<SendResult> {
    const to = toRecipient(toInput);
    const meta = { action: `send_${type}`, to, type, template: type === "template" ? String(content.name) : undefined };
    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...(isUserId(to) ? { recipient: to } : { to }),
      type,
      [type]: content,
    };
    if (context) payload.context = { message_id: context };
    // One person, one fingerprint: the same number with and without Brazil's ninth digit is a repeat.
    const fp = fingerprint(isUserId(to) ? payload : { ...payload, to: contactKey(to) });
    const callerKey = opts.idempotencyKey != null ? `k:${validKey(opts.idempotencyKey)}` : null;
    const fpKey = `f:${fp}`;

    // 1. A caller key we have seen: return the earlier outcome, never send twice.
    if (callerKey && !config.dryRun) {
      const running = inflight.get(callerKey);
      if (running) {
        const first = await running.catch(() => null);
        if (first) return duplicateOf(first, meta);
      }
      const seen = store.get(callerKey);
      if (seen && seen.fingerprint !== fp) {
        throw new Error("This idempotency_key was already used for a different message. Use a new key for each message.");
      }
      if (seen?.state === "sent") return duplicateOf({ messageId: seen.messageId, to: seen.to, dryRun: false }, meta);
      if (seen?.state === "uncertain" && !opts.confirmResend) throw uncertainBlock(to, seen.at);
    }

    // 2. The same message timed out moments ago: it may be on the customer's phone already.
    const doubt = config.dryRun ? undefined : store.get(fpKey);
    if (doubt?.state === "uncertain" && !opts.confirmResend) throw uncertainBlock(to, doubt.at);

    // 3. Identical send inside the dedupe window (or still running): one message only.
    if (!config.dryRun && config.dedupeSeconds > 0 && !opts.confirmResend) {
      const cutoff = now() - config.dedupeSeconds * 1000;
      for (const [k, v] of recent) if (v.at < cutoff) recent.delete(k);
      const hit = recent.get(fp);
      if (hit) {
        const first = await hit.result.catch(() => null);
        if (first) return duplicateOf(first, meta);
      }
    }

    let release: () => void;
    try {
      release = guard.reserve(to);
    } catch (error) {
      audit.write({ ...meta, outcome: "blocked", error: (error as Error).message });
      throw error;
    }
    if (config.dryRun) {
      release();
      audit.write({ ...meta, outcome: "dry_run" });
      return { messageId: null, to, dryRun: true, payload };
    }

    const attempt = (async () => {
      const data = await graph<{ messages?: { id?: string }[] }>(`/${config.phoneNumberId}/messages`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return { messageId: data.messages?.[0]?.id ?? null, to, dryRun: false, sentAt: new Date(now()).toISOString() } satisfies SendResult;
    })();
    if (config.dedupeSeconds > 0) recent.set(fp, { at: now(), result: attempt });
    if (callerKey) inflight.set(callerKey, attempt);
    try {
      const result = await attempt;
      if (callerKey) store.set({ key: callerKey, state: "sent", fingerprint: fp, messageId: result.messageId, to, expiresAt: now() + keyTtl });
      if (doubt) store.delete(fpKey);
      audit.write({ ...meta, messageId: result.messageId, outcome: "sent" });
      return result;
    } catch (error) {
      recent.delete(fp);
      const message = error instanceof GraphApiError && error.code != null ? `${error.code} ${error.message}` : (error as Error).message;
      if (mayHaveBeenDelivered(error)) {
        // Keep the rate-limit slot: the message may well have gone out.
        store.set({ key: fpKey, state: "uncertain", fingerprint: fp, messageId: null, to, expiresAt: now() + uncertainTtl });
        if (callerKey) store.set({ key: callerKey, state: "uncertain", fingerprint: fp, messageId: null, to, expiresAt: now() + keyTtl });
        audit.write({ ...meta, outcome: "uncertain", error: message });
        throw new UncertainDeliveryError(
          `Delivery uncertain: ${message}. Meta may already have delivered this message to ${to}. ` +
            `Check get_messages / get_message_status (or ask the person) before sending it again. ` +
            `An identical send is blocked for ${config.uncertainMinutes} min unless confirm_resend is true.`,
          error,
        );
      }
      release();
      if (callerKey) store.delete(callerKey);
      audit.write({ ...meta, outcome: "error", error: message });
      throw error;
    } finally {
      if (callerKey) inflight.delete(callerKey);
    }
  }

  function duplicateOf(first: SendResult, meta: Record<string, unknown>): SendResult {
    audit.write({ ...(meta as { action: string }), messageId: first.messageId, outcome: "duplicate" });
    return { ...first, duplicate: true };
  }

  function uncertainBlock(to: string, at: number): UncertainDeliveryError {
    const minutes = Math.round((now() - at) / 60_000);
    const when = minutes < 1 ? "moments ago" : `about ${minutes} min ago`;
    return new UncertainDeliveryError(
      `Not sent: the same message to ${to} timed out ${when} and may already have been delivered. ` +
        `Check get_messages / get_message_status first. To send it again anyway, repeat the call with confirm_resend: true.`,
    );
  }

  function validKey(key: string): string {
    const k = key.trim();
    if (!/^[\w.:-]{8,128}$/.test(k)) {
      throw new Error("idempotency_key must be 8–128 characters: letters, digits, '_', '-', '.', ':'.");
    }
    return k;
  }

  function requireWaba(): string {
    if (!config.wabaId) {
      throw new Error("WHATSAPP_BUSINESS_ACCOUNT_ID is not set. It is required for template operations.");
    }
    return config.wabaId;
  }

  // Template cache used to validate sends before they reach Meta (5 minutes).
  let templateCache: { at: number; list: Template[] } | null = null;

  async function cachedTemplates(): Promise<Template[]> {
    if (templateCache && now() - templateCache.at < 5 * 60_000) return templateCache.list;
    const list = await api.listTemplates();
    templateCache = { at: now(), list };
    return list;
  }

  async function validateTemplate(name: string, language: string, bodyParams: number | null) {
    if (!config.validateTemplates || !config.wabaId || config.dryRun) return;
    let list: Template[];
    try {
      list = await cachedTemplates();
    } catch {
      return; // validation is best-effort; Meta will still reject bad sends
    }
    const sameName = list.filter((t) => t.name === name);
    if (sameName.length === 0) {
      const close = list.filter((t) => t.name.includes(name) || name.includes(t.name)).map((t) => t.name);
      throw new Error(
        `Template "${name}" does not exist on this account.${close.length ? ` Did you mean: ${[...new Set(close)].join(", ")}?` : ""} Use list_templates.`,
      );
    }
    const match = sameName.find((t) => t.language === language);
    if (!match) {
      throw new Error(`Template "${name}" has no "${language}" version. Available: ${sameName.map((t) => t.language).join(", ")}.`);
    }
    if (match.status !== "APPROVED") {
      throw new Error(`Template "${name}" (${language}) is ${match.status}, not APPROVED. It can't be sent yet.`);
    }
    if (bodyParams != null && bodyParams !== match.parameterCount) {
      throw new Error(
        `Template "${name}" expects ${match.parameterCount} body parameter(s) but got ${bodyParams}. Body: "${match.body}"`,
      );
    }
  }

  const api = {
    config,
    suppression,


    async sendText(to: string, body: string, opts: { previewUrl?: boolean; replyTo?: string } & SendOptions = {}) {
      return send(to, "text", { body: clip(body, 4096), preview_url: opts.previewUrl ?? false }, opts.replyTo, opts);
    },

    async sendTemplate(
      to: string,
      name: string,
      language: string,
      opts: { bodyParams?: string[]; headerParams?: string[]; components?: unknown[] } & SendOptions = {},
    ) {
      // Blocked contacts fail fast, before any template lookup hits the API.
      const digits = toRecipient(to);
      try {
        guard.check(digits);
      } catch (error) {
        audit.write({ action: "send_template", to: digits, type: "template", template: name, outcome: "blocked", error: (error as Error).message });
        throw error;
      }
      await validateTemplate(name, language, opts.components?.length ? null : (opts.bodyParams?.length ?? 0));
      const template: Record<string, unknown> = { name, language: { code: language } };
      if (opts.components?.length) {
        template.components = opts.components;
      } else {
        const components: Record<string, unknown>[] = [];
        if (opts.headerParams?.length) {
          components.push({ type: "header", parameters: opts.headerParams.map((text) => ({ type: "text", text })) });
        }
        if (opts.bodyParams?.length) {
          components.push({ type: "body", parameters: opts.bodyParams.map((text) => ({ type: "text", text })) });
        }
        if (components.length) template.components = components;
      }
      return send(to, "template", template, undefined, opts);
    },

    async sendMedia(
      to: string,
      kind: MediaKind,
      source: { link?: string; mediaId?: string },
      opts: { caption?: string; filename?: string; replyTo?: string } & SendOptions = {},
    ) {
      if (!source.link === !source.mediaId) throw new Error("Provide exactly one of `link` or `media_id`.");
      if (source.link && !/^https:\/\//i.test(source.link)) throw new Error("Media links must be public https URLs.");
      const media: Record<string, string> = source.link ? { link: source.link } : { id: graphId(source.mediaId!, "media_id") };
      if (opts.caption && kind !== "audio" && kind !== "sticker") media.caption = clip(opts.caption, 1024);
      if (opts.filename && kind === "document") media.filename = opts.filename;
      return send(to, kind, media, opts.replyTo, opts);
    },

    async sendButtons(to: string, body: string, buttons: ButtonInput[], opts: { header?: string; footer?: string } & SendOptions = {}) {
      if (buttons.length < 1 || buttons.length > 3) throw new Error("Reply buttons: between 1 and 3 buttons.");
      const interactive: Record<string, unknown> = {
        type: "button",
        body: { text: clip(body, 1024) },
        action: {
          buttons: buttons.map((b, i) => ({ type: "reply", reply: { id: b.id ?? `btn_${i + 1}`, title: clip(b.title, 20) } })),
        },
      };
      if (opts.header) interactive.header = { type: "text", text: clip(opts.header, 60) };
      if (opts.footer) interactive.footer = { text: clip(opts.footer, 60) };
      return send(to, "interactive", interactive, undefined, opts);
    },

    async sendList(
      to: string,
      body: string,
      buttonText: string,
      sections: ListSectionInput[],
      opts: { header?: string; footer?: string } & SendOptions = {},
    ) {
      const rows = sections.reduce((n, s) => n + s.rows.length, 0);
      if (rows < 1 || rows > 10) throw new Error("List messages: between 1 and 10 rows in total.");
      let counter = 0;
      const interactive: Record<string, unknown> = {
        type: "list",
        body: { text: clip(body, 4096) },
        action: {
          button: clip(buttonText, 20),
          sections: sections.map((s) => ({
            ...(s.title ? { title: clip(s.title, 24) } : {}),
            rows: s.rows.map((r) => ({
              id: r.id ?? `row_${++counter}`,
              title: clip(r.title, 24),
              ...(r.description ? { description: clip(r.description, 72) } : {}),
            })),
          })),
        },
      };
      if (opts.header) interactive.header = { type: "text", text: clip(opts.header, 60) };
      if (opts.footer) interactive.footer = { text: clip(opts.footer, 60) };
      return send(to, "interactive", interactive, undefined, opts);
    },

    async sendLocation(to: string, latitude: number, longitude: number, opts: { name?: string; address?: string } & SendOptions = {}) {
      const place: Record<string, unknown> = { latitude, longitude };
      if (opts.name) place.name = opts.name;
      if (opts.address) place.address = opts.address;
      return send(to, "location", place, undefined, opts);
    },

    async sendReaction(to: string, messageId: string, emoji: string, opts: SendOptions = {}) {
      return send(to, "reaction", { message_id: messageId, emoji }, undefined, opts);
    },

    async markAsRead(messageId: string, typingIndicator = false) {
      const payload: Record<string, unknown> = { messaging_product: "whatsapp", status: "read", message_id: messageId };
      if (typingIndicator) payload.typing_indicator = { type: "text" };
      if (config.dryRun) return { ok: true, dryRun: true };
      await graph(`/${config.phoneNumberId}/messages`, { method: "POST", body: JSON.stringify(payload) });
      return { ok: true, dryRun: false };
    },

    async phoneInfo() {
      const fields = "display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,throughput";
      const get = (list: string) => graph<Record<string, unknown>>(`/${config.phoneNumberId}?fields=${list}`);
      try {
        return await get(`${fields},whatsapp_business_manager_messaging_limit`);
      } catch (error) {
        // Not every account or pinned Graph version has the limit field: the rest is still worth showing.
        if (error instanceof GraphApiError && error.code === 100) return get(fields);
        throw error;
      }
    },

    async listTemplates(opts: { status?: string; name?: string } = {}): Promise<Template[]> {
      const waba = requireWaba();
      const out: Template[] = [];
      let after: string | null = null;
      for (let page = 0; page < 10; page++) {
        const query = new URLSearchParams({ limit: "100", fields: "id,name,language,status,category,components" });
        if (opts.status) query.set("status", opts.status.toUpperCase());
        if (opts.name) query.set("name", opts.name);
        if (after) query.set("after", after);
        const data = await graph<{
          data?: { id?: string; name?: string; language?: string; status?: string; category?: string; components?: { type?: string; text?: string }[] }[];
          paging?: { cursors?: { after?: string }; next?: string };
        }>(`/${waba}/message_templates?${query}`);
        for (const t of data.data ?? []) {
          if (!t.name) continue;
          const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
          out.push({
            id: t.id ?? null,
            name: t.name,
            language: t.language ?? "",
            status: t.status ?? "",
            category: t.category ?? "",
            body,
            parameterCount: countPlaceholders(body),
          });
        }
        const next = data.paging?.cursors?.after;
        if (!data.paging?.next || !next || next === after) break;
        after = next;
      }
      return out;
    },

    async createTemplate(input: {
      name: string;
      language: string;
      category: "UTILITY" | "MARKETING" | "AUTHENTICATION";
      body: string;
      exampleValues?: string[];
      footer?: string;
    }) {
      const waba = requireWaba();
      if (!/^[a-z0-9_]{1,512}$/.test(input.name)) {
        throw new Error("Template names may only contain lowercase letters, numbers and underscores.");
      }
      const bodyComponent: Record<string, unknown> = { type: "BODY", text: input.body };
      const placeholders = countPlaceholders(input.body);
      if (placeholders > 0) {
        const examples = input.exampleValues ?? [];
        if (examples.length !== placeholders) {
          throw new Error(`The body has ${placeholders} placeholder(s); provide the same number of example_values.`);
        }
        bodyComponent.example = { body_text: [examples] };
      }
      const components: Record<string, unknown>[] = [bodyComponent];
      if (input.footer) components.push({ type: "FOOTER", text: input.footer });
      return graph<{ id?: string; status?: string; category?: string }>(`/${waba}/message_templates`, {
        method: "POST",
        body: JSON.stringify({ name: input.name, language: input.language, category: input.category, components }),
      });
    },

    async deleteTemplate(name: string) {
      const waba = requireWaba();
      return graph<{ success?: boolean }>(`/${waba}/message_templates?name=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
    },

    async uploadMediaFromUrl(url: string, mimeType?: string) {
      // Follow redirects by hand so every hop is checked, not just the first URL.
      let current = await assertPublicUrl(url, resolveHost);
      let response: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        response = await fetchImpl(current.toString(), { redirect: "manual", signal: AbortSignal.timeout(30_000) });
        const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
        if (!location) break;
        current = await assertPublicUrl(new URL(location, current).toString(), resolveHost);
        response = null;
      }
      if (!response) throw new Error(`Too many redirects for ${url}.`);
      if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) throw new Error("File is larger than WhatsApp's 100 MB limit.");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error("File is larger than WhatsApp's 100 MB limit.");
      const type = mimeType ?? response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
      const blob = new Blob([bytes], { type });
      const name = decodeURIComponent(current.pathname.split("/").pop() || "file");
      const form = new FormData();
      form.set("messaging_product", "whatsapp");
      form.set("type", type);
      form.set("file", blob, name);
      return graph<{ id?: string }>(`/${config.phoneNumberId}/media`, { method: "POST", body: form });
    },

    /** The file itself, for an agent that can look at it. */
    async downloadMedia(mediaId: string, limit: number) {
      const info = await api.getMedia(mediaId);
      if (!info.url) throw new Error("Meta returned no download URL for this media. Media ids expire after 30 days (7 for received files).");
      return { mimeType: (info.mime_type ?? "application/octet-stream").split(";")[0].trim(), bytes: await graph.download(info.url, limit) };
    },

    async getMedia(mediaId: string) {
      return graph<{ url?: string; mime_type?: string; file_size?: number; sha256?: string; id?: string }>(`/${graphId(mediaId, "media_id")}`);
    },
  };
  return api;
}

export type WhatsApp = ReturnType<typeof createWhatsApp>;
