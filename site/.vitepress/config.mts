import { defineConfig } from "vitepress";
import { withMermaid } from "vitepress-plugin-mermaid";

const repo = "https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp";

const enSidebar = [
  {
    text: "Guide",
    items: [
      { text: "Introduction", link: "/guide/introduction" },
      { text: "Getting started", link: "/guide/getting-started" },
      { text: "Client setup", link: "/guide/clients" },
      { text: "Receiving messages", link: "/guide/webhook" },
      { text: "Templates & the 24h window", link: "/guide/templates" },
    ],
  },
  {
    text: "Production",
    items: [
      { text: "Guardrails", link: "/guide/guardrails" },
      { text: "Deployment", link: "/guide/deployment" },
      { text: "Use it from your app", link: "/guide/integration" },
      { text: "Security", link: "/guide/security" },
    ],
  },
  {
    text: "Reference",
    items: [
      { text: "Tools, resources & prompts", link: "/reference/tools" },
      { text: "Configuration", link: "/reference/configuration" },
      { text: "Errors & hints", link: "/reference/errors" },
    ],
  },
  {
    text: "More",
    items: [
      { text: "FAQ", link: "/guide/faq" },
      { text: "Changelog", link: "/changelog" },
      { text: "Contributing", link: "/contributing" },
    ],
  },
];

const localSidebar = (prefix: string, t: Record<string, string>) => [
  {
    text: t.guide,
    items: [
      { text: t.start, link: `${prefix}/guide/getting-started` },
      { text: t.window, link: `${prefix}/guide/templates` },
      { text: t.faq, link: `${prefix}/guide/faq` },
    ],
  },
  {
    text: t.more,
    items: [
      { text: t.tools, link: "/reference/tools" },
      { text: t.config, link: "/reference/configuration" },
      { text: t.guardrails, link: "/guide/guardrails" },
      { text: t.deploy, link: "/guide/deployment" },
    ],
  },
];

export default withMermaid(
  defineConfig({
    title: "whatsapp-cloud-mcp",
    description: "MCP server for the official WhatsApp Business Cloud API, with guardrails for AI agents.",
    base: "/whatsapp-cloud-mcp/",
    cleanUrls: true,
    lastUpdated: true,
    head: [
      ["link", { rel: "icon", type: "image/png", href: "/whatsapp-cloud-mcp/favicon.png" }],
      ["meta", { name: "theme-color", content: "#25D366" }],
      ["meta", { property: "og:type", content: "website" }],
      ["meta", { property: "og:title", content: "whatsapp-cloud-mcp" }],
      ["meta", { property: "og:description", content: "Give your AI agent a real WhatsApp Business number, on the official Cloud API." }],
    ],
    themeConfig: {
      logo: "/logo.png",
      socialLinks: [{ icon: "github", link: repo }],
      search: { provider: "local" },
      editLink: { pattern: `${repo}/edit/main/site/:path`, text: "Edit this page on GitHub" },
      footer: {
        message: "Released under the MIT License. WhatsApp is a trademark of Meta Platforms, Inc.; this project is not affiliated with Meta.",
        copyright: "© 2026 Kallebe Gallo",
      },
    },
    locales: {
      root: {
        label: "English",
        lang: "en",
        themeConfig: {
          nav: [
            { text: "Guide", link: "/guide/getting-started" },
            { text: "Tools", link: "/reference/tools" },
            { text: "Configuration", link: "/reference/configuration" },
            { text: "v0.3.0", items: [{ text: "Changelog", link: "/changelog" }, { text: "Releases", link: `${repo}/releases` }] },
          ],
          sidebar: enSidebar,
        },
      },
      pt: {
        label: "Português",
        lang: "pt-BR",
        link: "/pt/",
        themeConfig: {
          nav: [
            { text: "Guia", link: "/pt/guide/getting-started" },
            { text: "Ferramentas", link: "/reference/tools" },
          ],
          sidebar: localSidebar("/pt", {
            guide: "Guia",
            start: "Como começar",
            window: "Modelos e janela de 24h",
            faq: "Perguntas frequentes",
            more: "Referência (em inglês)",
            tools: "Ferramentas",
            config: "Configuração",
            guardrails: "Travas de segurança",
            deploy: "Implantação",
          }),
          outline: { label: "Nesta página" },
          docFooter: { prev: "Anterior", next: "Próxima" },
          lastUpdated: { text: "Atualizado em" },
          editLink: { pattern: `${repo}/edit/main/site/:path`, text: "Editar esta página no GitHub" },
        },
      },
      it: {
        label: "Italiano",
        lang: "it",
        link: "/it/",
        themeConfig: {
          nav: [
            { text: "Guida", link: "/it/guide/getting-started" },
            { text: "Strumenti", link: "/reference/tools" },
          ],
          sidebar: localSidebar("/it", {
            guide: "Guida",
            start: "Per iniziare",
            window: "Modelli e finestra di 24 ore",
            faq: "Domande frequenti",
            more: "Riferimento (in inglese)",
            tools: "Strumenti",
            config: "Configurazione",
            guardrails: "Protezioni",
            deploy: "Messa in produzione",
          }),
          outline: { label: "In questa pagina" },
          docFooter: { prev: "Precedente", next: "Successiva" },
          lastUpdated: { text: "Aggiornato il" },
          editLink: { pattern: `${repo}/edit/main/site/:path`, text: "Modifica questa pagina su GitHub" },
        },
      },
    },
    mermaid: { theme: "neutral" },
  }),
);
