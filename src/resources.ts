import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ToolContext } from "./tools.js";

const json = (uri: string, data: unknown) => ({
  contents: [{ uri, mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
});

/** Read-only context the client can attach without a tool call. */
export function registerResources(server: McpServer, ctx: ToolContext) {
  const { wa, inbox } = ctx;
  server.registerResource(
    "templates",
    "whatsapp://templates",
    { title: "Approved message templates", description: "Templates you can send, with language and parameter count", mimeType: "application/json" },
    async (uri) => json(uri.href, wa.config.wabaId ? await wa.listTemplates({ status: "APPROVED" }) : { error: "WHATSAPP_BUSINESS_ACCOUNT_ID not set" }),
  );

  server.registerResource(
    "phone",
    "whatsapp://phone",
    { title: "Business phone status", description: "Number, verified name, quality rating and messaging limit", mimeType: "application/json" },
    async (uri) => json(uri.href, await wa.phoneInfo()),
  );

  server.registerResource(
    "conversations",
    "whatsapp://conversations",
    { title: "Recent conversations", description: "Contacts who wrote recently (requires the webhook inbox)", mimeType: "application/json" },
    async (uri) => json(uri.href, ctx.webhookEnabled ? inbox.conversations(50) : { error: "inbox is off" }),
  );
}

/** Reusable, safe workflows exposed as slash-commands in clients that support prompts. */
export function registerPrompts(server: McpServer) {
  server.registerPrompt(
    "reply_to_customer",
    {
      title: "Reply to a customer",
      description: "Read the latest messages from a contact and draft a reply, choosing free text or a template based on the 24h window",
      argsSchema: { phone: z.string().describe("Customer phone number"), goal: z.string().optional().describe("What the reply should achieve") },
    },
    ({ phone, goal }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Help me reply on WhatsApp to ${phone}.`,
              goal ? `Goal of the reply: ${goal}.` : "",
              "1. Call get_messages with from set to that number and summarize what they said.",
              "2. If the 24h window is open, draft a short, friendly free-form reply (send_text, or send_buttons/send_list when there are choices).",
              "3. If the window is closed, call list_templates and pick the most suitable APPROVED template and its parameters.",
              "4. Show me the exact message and wait for my confirmation before sending anything.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "appointment_reminder",
    {
      title: "Send an appointment reminder",
      description: "Find a reminder template and send it with confirm/reschedule handling",
      argsSchema: { phone: z.string(), name: z.string(), when: z.string().describe("e.g. tomorrow at 2pm") },
    },
    ({ phone, name, when }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Send an appointment reminder on WhatsApp to ${name} (${phone}) for ${when}. ` +
              "Use list_templates to find an APPROVED reminder template, fill its parameters, show me the final text, and send it with send_template after I confirm. " +
              "If they reply asking to reschedule, offer up to 10 options with send_list.",
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "inbox_digest",
    {
      title: "Inbox digest",
      description: "Summarize today's conversations and suggest who needs a reply first",
      argsSchema: {},
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Call list_conversations, then get_messages for each contact who wrote in the last 24 hours. " +
              "Give me a short digest: who wrote, what they want, urgency, and whether their 24h window is about to close. Do not send anything.",
          },
        },
      ],
    }),
  );
}
