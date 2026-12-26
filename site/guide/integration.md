# <img class="char" src="/char-arch.svg" alt=""> Use it from your app

Any program can use the server through an MCP client, not only chat apps. This is how you give the AI assistant inside your own product (a CRM, a booking system) a WhatsApp number while keeping a person in control.

## Connect

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function callWhatsApp(name: string, args: Record<string, unknown>) {
  const client = new Client({ name: "my-app", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(process.env.WHATSAPP_MCP_URL!), {
    requestInit: { headers: { Authorization: `Bearer ${process.env.WHATSAPP_MCP_TOKEN}` } },
  });
  await client.connect(transport);
  try {
    const result = await client.callTool({ name, arguments: args });
    return { ok: !result.isError, data: result.structuredContent, text: result.content };
  } finally {
    await client.close();
  }
}
```

## Let your model use the tools

`client.listTools()` returns JSON Schemas you can hand to any model that supports tool calling (OpenAI-compatible APIs, Anthropic, Groq…). Strip the `$schema` key if your provider rejects it.

**Recommended pattern: read freely, send only after a click.**

```mermaid
sequenceDiagram
    actor U as Person
    participant App as Your app
    participant LLM as Model
    participant M as whatsapp-cloud-mcp
    U->>App: "Remind Ana about tomorrow"
    App->>LLM: question + tools
    LLM->>App: call list_templates
    App->>M: list_templates
    M-->>App: templates
    LLM->>App: call send_template(...)
    App-->>U: card: "Send reminder to Ana?" [Confirm] [Cancel]
    U->>App: Confirm
    App->>M: send_template(...)
    M-->>App: wamid
```

1. Give the model the read tools (`list_templates`, `get_messages`, `list_conversations`, `get_message_status`, `get_phone_info`, `server_status`) and run them straight away.
2. For send tools, **don't call the MCP server**. Store the call as a pending action (single use, short expiry) and show the person a card with the recipient and the text.
3. Run the tool only when they click Confirm, passing the pending action's id as `idempotency_key`: a double click, a retry or a restart can then never send it twice. Check your own "do not contact" list again at that moment.
5. If the result says `Delivery uncertain`, show it to the person as "may have been sent" and don't retry automatically. Hide `confirm_resend` from the model: only a person who checked the phone should send it again.
4. Expose a short allowlist of tools to the model. Leave `delete_template` and `create_template` out unless you need them.

## Forwarding the webhook

Meta allows one webhook URL per app. Keep your app as the public endpoint and forward the **raw** body with its signature:

```ts
// after your own handling of the event
await fetch(new URL("/webhook", process.env.WHATSAPP_MCP_URL), {
  method: "POST",
  headers: { "content-type": "application/json", "x-hub-signature-256": signature },
  body: rawBody, // the exact bytes Meta sent; re-serialized JSON breaks the signature
  signal: AbortSignal.timeout(5000),
}).catch(() => {}); // never let the MCP server slow down your webhook
```

Both sides verify the signature with the same app secret.

## Keep consent in sync

If your app has its own opt-out list or a "do not contact" flag, check it before proposing a send and again before confirming. The MCP server blocks the contacts on *its* list; it can't see yours.
