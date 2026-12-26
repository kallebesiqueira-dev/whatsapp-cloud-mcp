import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GraphApiError, hintFor } from "./graph.js";
import type { Inbox } from "./inbox.js";
import type { SuppressionList } from "./optout.js";
import type { WhatsApp } from "./whatsapp.js";

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

function ok(data: unknown): ToolResult {
  if (typeof data === "string") return { content: [{ type: "text", text: data }] };
  // structuredContent lets clients use results programmatically; it must be an object.
  const structured = Array.isArray(data) ? { items: data } : (data as Record<string, unknown>);
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: structured };
}

function fail(error: unknown): ToolResult {
  if (error instanceof GraphApiError) {
    const hint = hintFor(error.code);
    const lines = [`WhatsApp API error${error.code != null ? ` ${error.code}` : ""}: ${error.message}`];
    if (error.details) lines.push(`Details: ${error.details}`);
    if (hint) lines.push(`Hint: ${hint}`);
    return { content: [{ type: "text", text: lines.join("\n") }], isError: true };
  }
  return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
}

function run<A>(fn: (args: A) => Promise<unknown> | unknown) {
  return async (args: A): Promise<ToolResult> => {
    try {
      return ok(await fn(args));
    } catch (error) {
      return fail(error);
    }
  };
}

const to = z.string().describe("Recipient phone number in international format, e.g. +5575999990000");

/** Delivery controls shared by every send tool. */
const delivery = {
  idempotency_key: z
    .string()
    .min(8)
    .max(128)
    .optional()
    .describe(
      "Optional key you choose for this message (e.g. an order or task id). The same key is sent at most once, even if you retry or the server restarts.",
    ),
  confirm_resend: z
    .boolean()
    .optional()
    .describe(
      "Only after an 'uncertain delivery' error, and only once the person confirmed the message did not arrive: send it again anyway.",
    ),
};
type Delivery = { idempotency_key?: string; confirm_resend?: boolean };
const dopts = (a: Delivery) => ({ idempotencyKey: a.idempotency_key, confirmResend: a.confirm_resend });
const send = { destructiveHint: false, idempotentHint: false, openWorldHint: true, readOnlyHint: false } as const;
const read = { readOnlyHint: true, openWorldHint: true } as const;

export interface ToolContext {
  wa: WhatsApp;
  inbox: Inbox;
  suppression: SuppressionList;
  webhookEnabled: boolean;
}

export function registerTools(server: McpServer, ctx: ToolContext) {
  const { wa, inbox, suppression, webhookEnabled } = ctx;
  const withWindowNote = <T extends object>(contact: string, result: T) => {
    const note = windowNote(contact);
    return note ? { ...result, note } : result;
  };
  const windowNote = (contact: string) => {
    if (!webhookEnabled) return undefined;
    const w = inbox.windowOpen(contact);
    return w.open
      ? undefined
      : "Note: no message from this contact in the last 24h, so free-form messages will likely fail (error 131047). Use send_template.";
  };

  server.registerTool(
    "send_text",
    {
      title: "Send text message",
      description:
        "Send a free-form text message. Only works within 24h of the contact's last message to you (customer service window); otherwise use send_template.",
      inputSchema: {
        ...delivery,
        to,
        body: z.string().min(1).max(4096).describe("Message text (WhatsApp formatting like *bold* and _italic_ works)"),
        preview_url: z.boolean().optional().describe("Render a preview for the first URL in the text"),
        reply_to: z.string().optional().describe("Message id (wamid) to quote/reply to"),
      },
      annotations: send,
    },
    run(async (a: { to: string; body: string; preview_url?: boolean; reply_to?: string } & Delivery) => {
      const result = await wa.sendText(a.to, a.body, { previewUrl: a.preview_url, replyTo: a.reply_to, ...dopts(a) });
      const note = windowNote(a.to);
      return note ? { ...result, note } : result;
    }),
  );

  server.registerTool(
    "send_template",
    {
      title: "Send template message",
      description:
        "Send a pre-approved message template. This is the only way to start a conversation or message someone outside the 24h window. Use list_templates to find names, languages and parameter counts.",
      inputSchema: {
        ...delivery,
        to,
        name: z.string().describe("Template name, e.g. hello_world"),
        language: z.string().default("en_US").describe("Template language code, e.g. pt_BR, en_US, it"),
        body_params: z.array(z.string()).optional().describe("Values for {{1}}, {{2}}... in the template body, in order"),
        header_params: z.array(z.string()).optional().describe("Values for text placeholders in the header"),
        components: z
          .array(z.record(z.string(), z.unknown()))
          .optional()
          .describe("Advanced: raw Cloud API components array (overrides body_params/header_params)"),
      },
      annotations: send,
    },
    run((a: { to: string; name: string; language: string; body_params?: string[]; header_params?: string[]; components?: unknown[] } & Delivery) =>
      wa.sendTemplate(a.to, a.name, a.language, {
        ...dopts(a),
        bodyParams: a.body_params,
        headerParams: a.header_params,
        components: a.components,
      }),
    ),
  );

  server.registerTool(
    "send_media",
    {
      title: "Send image, video, audio, document or sticker",
      description: "Send media by public https link or by a media_id returned from upload_media.",
      inputSchema: {
        ...delivery,
        to,
        type: z.enum(["image", "video", "audio", "document", "sticker"]),
        link: z.string().url().optional().describe("Public https URL of the file"),
        media_id: z.string().optional().describe("Id from upload_media (use instead of link)"),
        caption: z.string().max(1024).optional().describe("Caption (not for audio/sticker)"),
        filename: z.string().optional().describe("File name shown for documents"),
        reply_to: z.string().optional(),
      },
      annotations: send,
    },
    run(async (a: { to: string; type: "image" | "video" | "audio" | "document" | "sticker"; link?: string; media_id?: string; caption?: string; filename?: string; reply_to?: string } & Delivery) => withWindowNote(a.to, await wa.sendMedia(a.to, a.type, { link: a.link, mediaId: a.media_id }, { caption: a.caption, filename: a.filename, replyTo: a.reply_to, ...dopts(a) }))),
  );

  server.registerTool(
    "send_buttons",
    {
      title: "Send reply buttons",
      description: "Send a message with up to 3 quick-reply buttons (24h window only). Replies arrive with the button title.",
      inputSchema: {
        ...delivery,
        to,
        body: z.string().min(1).max(1024),
        buttons: z.array(z.object({ id: z.string().optional(), title: z.string().min(1).max(20) })).min(1).max(3),
        header: z.string().max(60).optional(),
        footer: z.string().max(60).optional(),
      },
      annotations: send,
    },
    run(async (a: { to: string; body: string; buttons: { id?: string; title: string }[]; header?: string; footer?: string } & Delivery) => withWindowNote(a.to, await wa.sendButtons(a.to, a.body, a.buttons, { header: a.header, footer: a.footer, ...dopts(a) }))),
  );

  server.registerTool(
    "send_list",
    {
      title: "Send list menu",
      description: "Send a menu with up to 10 options grouped in sections (24h window only). Great for booking slots or services.",
      inputSchema: {
        ...delivery,
        to,
        body: z.string().min(1).max(4096),
        button_text: z.string().min(1).max(20).describe("Label of the button that opens the list, e.g. 'See options'"),
        sections: z
          .array(
            z.object({
              title: z.string().max(24).optional(),
              rows: z.array(z.object({ id: z.string().optional(), title: z.string().min(1).max(24), description: z.string().max(72).optional() })).min(1),
            }),
          )
          .min(1)
          .max(10),
        header: z.string().max(60).optional(),
        footer: z.string().max(60).optional(),
      },
      annotations: send,
    },
    run(async (a: { to: string; body: string; button_text: string; sections: { title?: string; rows: { id?: string; title: string; description?: string }[] }[]; header?: string; footer?: string } & Delivery) => withWindowNote(a.to, await wa.sendList(a.to, a.body, a.button_text, a.sections, { header: a.header, footer: a.footer, ...dopts(a) }))),
  );

  server.registerTool(
    "send_location",
    {
      title: "Send location pin",
      description: "Send a map location (24h window only).",
      inputSchema: {
        ...delivery,
        to,
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        name: z.string().optional(),
        address: z.string().optional(),
      },
      annotations: send,
    },
    run(async (a: { to: string; latitude: number; longitude: number; name?: string; address?: string } & Delivery) => withWindowNote(a.to, await wa.sendLocation(a.to, a.latitude, a.longitude, { name: a.name, address: a.address, ...dopts(a) }))),
  );

  server.registerTool(
    "send_reaction",
    {
      title: "React to a message",
      description: "Add an emoji reaction to a received message. Use an empty emoji to remove the reaction.",
      inputSchema: { to, message_id: z.string(), emoji: z.string().max(8), ...delivery },
      annotations: send,
    },
    run((a: { to: string; message_id: string; emoji: string } & Delivery) => wa.sendReaction(a.to, a.message_id, a.emoji, dopts(a))),
  );

  server.registerTool(
    "mark_as_read",
    {
      title: "Mark message as read",
      description: "Mark a received message as read (blue ticks), optionally showing a typing indicator.",
      inputSchema: { message_id: z.string(), typing_indicator: z.boolean().optional() },
      annotations: { idempotentHint: true, openWorldHint: true },
    },
    run((a: { message_id: string; typing_indicator?: boolean }) => wa.markAsRead(a.message_id, a.typing_indicator)),
  );

  server.registerTool(
    "list_templates",
    {
      title: "List message templates",
      description: "List the account's message templates with status, language, body text and number of parameters.",
      inputSchema: {
        status: z.enum(["APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED"]).optional(),
        name: z.string().optional().describe("Filter by (partial) template name"),
      },
      annotations: read,
    },
    run((a: { status?: string; name?: string }) => wa.listTemplates(a)),
  );

  server.registerTool(
    "create_template",
    {
      title: "Create message template",
      description:
        "Submit a new template for Meta review. Use {{1}}, {{2}}... for variables and provide one example value per variable. Approval usually takes minutes to hours.",
      inputSchema: {
        name: z.string().regex(/^[a-z0-9_]+$/).describe("lowercase_with_underscores"),
        language: z.string().describe("e.g. pt_BR, en_US, it"),
        category: z.enum(["UTILITY", "MARKETING", "AUTHENTICATION"]),
        body: z.string().min(1).max(1024),
        example_values: z.array(z.string()).optional(),
        footer: z.string().max(60).optional(),
      },
      annotations: { openWorldHint: true },
    },
    run((a: { name: string; language: string; category: "UTILITY" | "MARKETING" | "AUTHENTICATION"; body: string; example_values?: string[]; footer?: string }) =>
      wa.createTemplate({ ...a, exampleValues: a.example_values }),
    ),
  );

  server.registerTool(
    "delete_template",
    {
      title: "Delete message template",
      description: "Delete a template (all languages) by name. This cannot be undone.",
      inputSchema: { name: z.string() },
      annotations: { destructiveHint: true, openWorldHint: true },
    },
    run((a: { name: string }) => wa.deleteTemplate(a.name)),
  );

  server.registerTool(
    "upload_media",
    {
      title: "Upload media",
      description: "Download a file from a URL and upload it to WhatsApp. Returns a media_id for send_media (valid for 30 days).",
      inputSchema: { url: z.string().url(), mime_type: z.string().optional().describe("e.g. image/jpeg, application/pdf") },
      annotations: { openWorldHint: true },
    },
    run((a: { url: string; mime_type?: string }) => wa.uploadMediaFromUrl(a.url, a.mime_type)),
  );

  server.registerTool(
    "get_media",
    {
      title: "Get media info",
      description: "Get the temporary download URL, type and size of a media_id (e.g. an image a customer sent).",
      inputSchema: { media_id: z.string() },
      annotations: read,
    },
    run((a: { media_id: string }) => wa.getMedia(a.media_id)),
  );

  server.registerTool(
    "get_phone_info",
    {
      title: "Business phone status",
      description: "Show the business number, verified name, quality rating and messaging limit tier.",
      inputSchema: {},
      annotations: read,
    },
    run(() => wa.phoneInfo()),
  );

  const inboxDisabled = "The inbox is off. Set WHATSAPP_WEBHOOK_PORT and WHATSAPP_APP_SECRET and point your Meta webhook to this server to receive messages.";

  server.registerTool(
    "list_conversations",
    {
      title: "List recent conversations",
      description: "Contacts who messaged the business recently, newest first, with their last message.",
      inputSchema: { limit: z.number().int().min(1).max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    run((a: { limit?: number }) => (webhookEnabled ? inbox.conversations(a.limit) : inboxDisabled)),
  );

  server.registerTool(
    "get_messages",
    {
      title: "Read received messages",
      description: "Read incoming messages, optionally from one contact. Includes whether the 24h reply window is open.",
      inputSchema: {
        from: z.string().optional().describe("Only messages from this phone number"),
        since_minutes: z.number().int().min(1).optional().describe("Only messages from the last N minutes"),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    run((a: { from?: string; since_minutes?: number; limit?: number }) => {
      if (!webhookEnabled) return inboxDisabled;
      const messages = inbox.messages({
        from: a.from,
        since: a.since_minutes ? Date.now() - a.since_minutes * 60_000 : undefined,
        limit: a.limit,
      });
      if (!a.from) return messages;
      return { window: inbox.windowOpen(a.from), messages };
    }),
  );

  server.registerTool(
    "get_message_status",
    {
      title: "Delivery status",
      description: "Delivery history (sent, delivered, read, failed) of a message you sent, from webhook updates.",
      inputSchema: { message_id: z.string() },
      annotations: { readOnlyHint: true },
    },
    run((a: { message_id: string }) => (webhookEnabled ? inbox.status(a.message_id) : inboxDisabled)),
  );

  server.registerTool(
    "list_opt_outs",
    {
      title: "List opted-out contacts",
      description: "Contacts who asked to stop receiving messages (detected automatically from STOP/PARAR/SAIR... replies or added manually). Sends to them are blocked.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    run(() => suppression.list()),
  );

  server.registerTool(
    "add_opt_out",
    {
      title: "Block a contact (opt-out)",
      description: "Record that a contact asked not to be messaged (e.g. they said so in a call). All future sends to this number are blocked.",
      inputSchema: { phone: to, reason: z.string().max(200).optional() },
      annotations: { idempotentHint: true },
    },
    run((a: { phone: string; reason?: string }) => suppression.add(a.phone, a.reason ?? "added manually")),
  );

  server.registerTool(
    "server_status",
    {
      title: "Server status and guardrails",
      description: "Show how this server is configured: dry-run, allowlist, rate limit, dedupe window, inbox and opt-out counts.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    run(() => {
      const c = wa.config;
      return {
        phoneNumberId: c.phoneNumberId,
        templatesEnabled: c.wabaId != null,
        dryRun: c.dryRun,
        allowlist: c.allowedRecipients.length ? `${c.allowedRecipients.length} number(s)` : "off (any number)",
        maxPerMinute: c.maxPerMinute || "off",
        dedupeSeconds: c.dedupeSeconds || "off",
        idempotencyKeys: c.idempotencyFile ? `persisted, ${c.idempotencyHours}h` : `memory only, ${c.idempotencyHours}h`,
        uncertainResendBlockMinutes: c.uncertainMinutes || "off",
        templateValidation: c.validateTemplates,
        inbox: webhookEnabled ? "on" : "off",
        optOuts: suppression.list().length,
        auditLog: c.auditFile ? "on" : "off",
        transport: c.transport,
      };
    }),
  );
}
