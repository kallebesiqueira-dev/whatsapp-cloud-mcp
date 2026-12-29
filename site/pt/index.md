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
    title: Teste em 30 segundos
    details: Com --demo você brinca com contatos simulados, sem conta na Meta. Para o seu número real, basta um comando npx no Claude Desktop, Claude Code, Cursor ou VS Code. Sem build e sem banco de dados.
  - icon: { src: /char-clock.svg }
    title: Conhece a regra das 24 horas
    details: As ferramentas, os erros e a caixa de entrada dizem ao agente quando dá para mandar texto livre e quando é preciso um modelo.
  - icon: { src: /char-responsibly.svg }
    title: Respeita o consentimento
    details: Quem responde STOP, PARAR ou SAIR é bloqueado automaticamente, com ou sem o 9 no número. Lista de permitidos e limite por minuto seguram um agente descontrolado.
  - icon: { src: /char-chat.svg }
    title: Vê fotos e espera respostas
    details: O agente olha a foto que o cliente mandou e espera a resposta, tudo na mesma conversa.
  - icon: { src: /char-remote.svg }
    title: Nível produção, local ou remoto
    details: Sem mensagem duplicada, com validação de modelos, log de auditoria e webhook assinado. No computador, em servidor HTTP ou Docker.
---

<img class="demo" src="/demo.gif" alt="O agente envia um lembrete pelo WhatsApp, lê a resposta e oferece novos horários" width="900">
