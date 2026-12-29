# <img class="char" src="/char-rocket.svg" alt=""> Getting started

From zero to your first message in three steps.

::: tip Just curious? Try the demo
`claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo` starts with four simulated contacts: no Meta account, no token, nothing sent. Ask your agent to check the inbox, look at Ana's photo and answer her.
:::

## 1. Get Cloud API credentials

1. Go to [Meta for Developers](https://developers.facebook.com/apps), create an app of type **Business** and add the **WhatsApp** product.
2. In **WhatsApp → API Setup**, copy the **Phone number ID** and the **WhatsApp Business Account ID** (WABA ID), and generate an **access token**.
3. For production, create a **System User** in Business Settings and generate a permanent token with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions. The temporary token from API Setup expires after 24 hours.

::: tip Free test number
Every Meta app comes with a test number that can message up to 5 verified recipients. It's perfect for trying the server before you connect your real number.
:::

## 2. Add the server to your client

The quickest path is Claude Desktop. Open `claude_desktop_config.json` and add:

```json
{
  "mcpServers": {
    "whatsapp": {
      "command": "npx",
      "args": ["-y", "@kallebegallo/whatsapp-cloud-mcp"],
      "env": {
        "WHATSAPP_ACCESS_TOKEN": "EAAG...",
        "WHATSAPP_PHONE_NUMBER_ID": "1234567890",
        "WHATSAPP_BUSINESS_ACCOUNT_ID": "9876543210",
        "WHATSAPP_ALLOWED_RECIPIENTS": "+5575999990000",
        "WHATSAPP_DRY_RUN": "true"
      }
    }
  }
}
```

Restart the client. Other clients (Claude Code, Cursor, VS Code, remote servers) are covered in [Client setup](./clients).

::: warning Start in dry run
With `WHATSAPP_DRY_RUN=true` every send tool returns the exact JSON it *would* post, and nothing leaves your machine. Remove it when you're ready to send for real. Keep `WHATSAPP_ALLOWED_RECIPIENTS` set to your own number while testing.
:::

## 3. Try it

First, check the setup with the same variables: `npx -y @kallebegallo/whatsapp-cloud-mcp doctor`. It verifies the token, number, templates, webhook and files, and says how to fix what's wrong.

Ask your agent:

> *Check my WhatsApp number's quality rating and list my approved templates.*

Then:

> *Send the hello_world template to +55 75 99999-0000.*

The agent calls `get_phone_info`, `list_templates` and `send_template`. In dry run you see the payload; without it, you get a message id (`wamid...`) and the message arrives.

## What next

- Let the agent read replies: [Receiving messages](./webhook).
- Understand when free text works: [Templates & the 24h window](./templates).
- Before going live with customers: [Guardrails](./guardrails) and [Deployment](./deployment).
