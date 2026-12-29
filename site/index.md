---
layout: home

hero:
  name: whatsapp-cloud-mcp
  text: A real WhatsApp Business number for your AI agent
  tagline: MCP server for the official WhatsApp Cloud API. Send templates, media, buttons and lists, read replies, and keep your number safe with guardrails built in.
  image:
    src: /logo.png
    alt: whatsapp-cloud-mcp
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Try the demo
      link: /guide/getting-started
    - theme: alt
      text: Why this one
      link: /guide/introduction
    - theme: alt
      text: GitHub
      link: https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp

features:
  - icon: { src: /char-shield.svg }
    title: Official API only
    details: Built on Meta's Cloud API, not WhatsApp Web automation, so your business number isn't at risk of a ban.
  - icon: { src: /char-rocket.svg }
    title: Try it in 30 seconds
    details: Add --demo and play with simulated contacts, no Meta account needed. For your real number, it takes one npx command in Claude Desktop, Claude Code, Cursor or VS Code. No build step, no database.
  - icon: { src: /char-clock.svg }
    title: Knows the 24-hour rule
    details: Tool descriptions, errors and the inbox tell the agent when free text works and when it must use a template.
  - icon: { src: /char-responsibly.svg }
    title: Respects consent
    details: STOP replies in six languages block the contact automatically. Allowlists and a per-minute cap stop runaway agents.
  - icon: { src: /char-chat.svg }
    title: Sees photos, waits for replies
    details: The agent can look at the picture a customer sent and wait for the answer, all in one conversation.
  - icon: { src: /char-remote.svg }
    title: Production-ready, local or remote
    details: No double messages, template checks, an audit log and signed webhooks. stdio on your desktop, HTTP or Docker on a server.
---

<img class="demo" src="/demo.gif" alt="An AI agent sends a WhatsApp reminder template, reads the reply and offers new slots with a list menu" width="900">

## In one picture

<img class="demo" src="/architecture.gif" alt="Animated architecture: request from you to the agent, through the guardrails to Meta and the customer, and back through the signed webhook" width="960">

## What people build with it

- **Appointment reminders** that read the reply and offer new slots when the client can't make it.
- **Lead follow-up** from a CRM, with a human clicking "send" on every message.
- **An inbox digest** every morning: who wrote, who is waiting, who needs a template because the 24h window closed.
- **Customer support** where the agent drafts and a person approves.
