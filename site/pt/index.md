---
layout: home

hero:
  name: whatsapp-cloud-mcp
  text: Um número de WhatsApp Business de verdade para o seu agente de IA
  tagline: Servidor MCP para a API oficial do WhatsApp (Cloud API da Meta). Envie modelos, mídia, botões e listas, leia as respostas e proteja o seu número com travas de segurança prontas.
  image:
    src: /logo.png
    alt: whatsapp-cloud-mcp
  actions:
    - theme: brand
      text: Como começar
      link: /pt/guide/getting-started
    - theme: alt
      text: Ferramentas
      link: /reference/tools
    - theme: alt
      text: GitHub
      link: https://github.com/kallebesiqueira-dev/whatsapp-cloud-mcp

features:
  - icon: { src: /char-shield.svg }
    title: Só API oficial
    details: Usa a Cloud API da Meta, não automação do WhatsApp Web. O seu número não corre risco de banimento por causa da integração.
  - icon: { src: /char-rocket.svg }
    title: Funcionando em 5 minutos
    details: Um comando npx no Claude Desktop, Claude Code, Cursor ou VS Code. Sem build e sem banco de dados.
  - icon: { src: /char-clock.svg }
    title: Conhece a regra das 24 horas
    details: As ferramentas, os erros e a caixa de entrada dizem ao agente quando dá para mandar texto livre e quando é preciso um modelo.
  - icon: { src: /char-responsibly.svg }
    title: Respeita o consentimento
    details: Quem responde STOP, PARAR ou SAIR é bloqueado automaticamente. Lista de permitidos e limite por minuto seguram um agente descontrolado.
  - icon: { src: /char-bolt.svg }
    title: Nível produção
    details: Envios sem duplicidade, validação de modelos, novas tentativas seguras, log de auditoria e webhook assinado.
  - icon: { src: /char-remote.svg }
    title: Local ou remoto
    details: stdio no computador, HTTP com token no servidor e imagem Docker.
---

<img class="demo" src="/demo.gif" alt="O agente envia um lembrete pelo WhatsApp, lê a resposta e oferece novos horários" width="900">
