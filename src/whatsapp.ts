import { createHash } from "node:crypto";
import { AuditLog } from "./audit.js";
import type { Config } from "./config.js";
import { createGraph, GraphApiError, type FetchLike, type GraphOptions } from "./graph.js";
import { SendGuard } from "./guard.js";
import { SuppressionList } from "./optout.js";
import { toE164Digits } from "./phone.js";

export type MediaKind = "image" | "video" | "audio" | "document" | "sticker";

export interface SendResult {
  messageId: string | null;
  to: string;
  dryRun: boolean;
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

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export function createWhatsApp(config: Config, depsOrFetch: WhatsAppDeps | FetchLike = {}) {
  const deps: WhatsAppDeps = typeof depsOrFetch === "function" ? { fetchImpl: depsOrFetch } : depsOrFetch;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const graph = createGraph(config, { ...deps.graph, fetchImpl });
  const suppression = deps.suppression ?? new SuppressionList();
  const audit = deps.audit ?? new AuditLog(null);
  const guard = new SendGuard(config, now, suppression);
  const recent = new Map<string, { at: number; result: SendResult }>();

  function fingerprint(payload: Record<string, unknown>): string {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  async function send(toInput: string, type: string, content: Record<string, unknown>, context?: string): Promise<SendResult> {
    const to = toE164Digits(toInput);
    const meta = { action: `send_${type}`, to, type, template: type === "template" ? String(content.name) : undefined };
    try {
      guard.check(to);
    } catch (error) {
      audit.write({ ...meta, outcome: "blocked", error: (error as Error).message });
      throw error;
    }
    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type,
      [type]: content,
    };
    if (context) payload.context = { message_id: context };
    if (config.dryRun) {
      audit.write({ ...meta, outcome: "dry_run" });
      return { messageId: null, to, dryRun: true, payload };
    }

    // Agents retry on timeouts and sometimes repeat themselves: never send the
    // exact same message to the same person twice within the dedupe window.
    const key = fingerprint(payload);
    if (config.dedupeSeconds > 0) {
      const cutoff = now() - config.dedupeSeconds * 1000;
      for (const [k, v] of recent) if (v.at < cutoff) recent.delete(k);
      const hit = recent.get(key);
      if (hit) {
        audit.write({ ...meta, messageId: hit.result.messageId, outcome: "duplicate" });
        return { ...hit.result, duplicate: true };
      }
    }

    try {
      const data = await graph<{ messages?: { id?: string }[] }>(`/${config.phoneNumberId}/messages`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      guard.record();
      const result: SendResult = { messageId: data.messages?.[0]?.id ?? null, to, dryRun: false };
      if (config.dedupeSeconds > 0) recent.set(key, { at: now(), result });
      audit.write({ ...meta, messageId: result.messageId, outcome: "sent" });
      return result;
    } catch (error) {
      const message = error instanceof GraphApiError && error.code != null ? `${error.code} ${error.message}` : (error as Error).message;
      audit.write({ ...meta, outcome: "error", error: message });
      throw error;
    }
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


    async sendText(to: string, body: string, opts: { previewUrl?: boolean; replyTo?: string } = {}) {
      return send(to, "text", { body: clip(body, 4096), preview_url: opts.previewUrl ?? false }, opts.replyTo);
    },

    async sendTemplate(
      to: string,
      name: string,
      language: string,
      opts: { bodyParams?: string[]; headerParams?: string[]; components?: unknown[] } = {},
    ) {
      // Blocked contacts fail fast, before any template lookup hits the API.
      const digits = toE164Digits(to);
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
      return send(to, "template", template);
    },

    async sendMedia(
      to: string,
      kind: MediaKind,
      source: { link?: string; mediaId?: string },
      opts: { caption?: string; filename?: string; replyTo?: string } = {},
    ) {
      if (!source.link === !source.mediaId) throw new Error("Provide exactly one of `link` or `media_id`.");
      if (source.link && !/^https:\/\//i.test(source.link)) throw new Error("Media links must be public https URLs.");
      const media: Record<string, string> = source.link ? { link: source.link } : { id: source.mediaId! };
      if (opts.caption && kind !== "audio" && kind !== "sticker") media.caption = clip(opts.caption, 1024);
      if (opts.filename && kind === "document") media.filename = opts.filename;
      return send(to, kind, media, opts.replyTo);
    },

    async sendButtons(to: string, body: string, buttons: ButtonInput[], opts: { header?: string; footer?: string } = {}) {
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
      return send(to, "interactive", interactive);
    },

    async sendList(
      to: string,
      body: string,
      buttonText: string,
      sections: ListSectionInput[],
      opts: { header?: string; footer?: string } = {},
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
      return send(to, "interactive", interactive);
    },

    async sendLocation(to: string, latitude: number, longitude: number, opts: { name?: string; address?: string } = {}) {
      return send(to, "location", { latitude, longitude, ...opts });
    },

    async sendReaction(to: string, messageId: string, emoji: string) {
      return send(to, "reaction", { message_id: messageId, emoji });
    },

    async markAsRead(messageId: string, typingIndicator = false) {
      const payload: Record<string, unknown> = { messaging_product: "whatsapp", status: "read", message_id: messageId };
      if (typingIndicator) payload.typing_indicator = { type: "text" };
      if (config.dryRun) return { ok: true, dryRun: true };
      await graph(`/${config.phoneNumberId}/messages`, { method: "POST", body: JSON.stringify(payload) });
      return { ok: true, dryRun: false };
    },

    async phoneInfo() {
      return graph<Record<string, unknown>>(
        `/${config.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier,code_verification_status,platform_type,throughput`,
      );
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
      if (!/^https?:\/\//i.test(url)) throw new Error("url must be an http(s) URL.");
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
      const type = mimeType ?? response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
      const blob = new Blob([await response.arrayBuffer()], { type });
      const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "file");
      const form = new FormData();
      form.set("messaging_product", "whatsapp");
      form.set("type", type);
      form.set("file", blob, name);
      return graph<{ id?: string }>(`/${config.phoneNumberId}/media`, { method: "POST", body: form });
    },

    async getMedia(mediaId: string) {
      return graph<{ url?: string; mime_type?: string; file_size?: number; sha256?: string; id?: string }>(`/${mediaId}`);
    },
  };
  return api;
}

export type WhatsApp = ReturnType<typeof createWhatsApp>;
