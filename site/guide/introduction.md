# <img class="char" src="/char-why.svg" alt=""> Introduction

**whatsapp-cloud-mcp** is a [Model Context Protocol](https://modelcontextprotocol.io) server that connects AI agents (Claude, Cursor, VS Code and any MCP client) to the **official WhatsApp Business Cloud API** from Meta.

The agent gets 22 tools to send templates, text, media, buttons, list menus, locations and reactions, read replies, look at photos, wait for an answer, follow delivery statuses, and manage templates. Every send passes through a guardrail pipeline, so a looping or confused agent can't spam your contacts or ruin your number's quality rating.

## Who it is for

- Businesses that already have, or want, a WhatsApp Business number and want an agent to help with reminders, follow-ups and support.
- Developers adding WhatsApp to their own app through an agent, with a human approving every send.
- Agencies running WhatsApp for several clients from one place (one server per number).

## How it compares

There are two very different kinds of "WhatsApp MCP server":

| | whatsapp-cloud-mcp | WhatsApp Web bridges |
|---|---|---|
| Connection | Official Meta Cloud API | Your personal account through WhatsApp Web (QR code) |
| Ban risk | None from the integration itself | High: automation of a personal account breaks WhatsApp's terms |
| Messaging customers at scale | Yes, with templates | No |
| Templates, buttons, list menus | Yes | Partial |
| Delivery and read receipts | Yes, signed webhook | Partial |
| Consent (STOP) handling | Automatic | No |
| Search your old personal chats | No | Yes |

WhatsApp Web bridges are great for searching your own chats. For anything that talks to customers, use the official API.

Meta also publishes the **WhatsApp Business Tools MCP**, which helps developers *configure* an integration (webhooks, payments, business verification). It doesn't send conversations to customers, so the two complement each other.

## What you need

- A Meta developer account and an app with the WhatsApp product (free, about 5 minutes).
- Node.js 20 or newer.
- An MCP client, such as Claude Desktop, Claude Code, Cursor or VS Code.

Next: [Getting started →](./getting-started)
