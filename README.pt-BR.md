<div align="center">

<img src="docs/assets/anim/header.svg" alt="whatsapp-cloud-mcp" width="900">

<img src="docs/assets/anim/typing-pt.svg" alt="" width="760">

<sub>🇺🇸 <a href="README.md">English</a> · 🇧🇷 <a href="README.pt-BR.md">Português</a> · 🇮🇹 <a href="README.it.md">Italiano</a></sub>

**Dê ao Claude, ao Cursor e a qualquer agente de IA compatível com MCP um número de WhatsApp de verdade.**

</div>

Servidor [MCP](https://modelcontextprotocol.io) para a **API oficial do WhatsApp Business (Cloud API, da Meta)**. Seu agente envia mensagens, modelos (templates), mídia, botões e listas, lê as mensagens recebidas e gerencia os modelos. Nada de automação não oficial do WhatsApp Web, então seu número não corre risco de banimento.

<p align="center"><img src="docs/assets/demo.gif" alt="Demonstração: o agente envia um lembrete pelo WhatsApp, lê a resposta e oferece novos horários" width="900"></p>

<p align="center"><sub>▶️ <a href="docs/assets/demo.mp4">Ver o vídeo em HD (MP4)</a> · 📖 <a href="https://kallebesiqueira-dev.github.io/whatsapp-cloud-mcp/pt/">Documentação</a></sub></p>

```
Você: "Manda pra Ana o modelo de lembrete do horário de amanhã às 14h"
Claude → list_templates → send_template(to: +5575..., name: "lembrete", body_params: ["Ana", "amanhã 14h"])
✅ Enviado (wamid.HBgM...)
```

## <img src="docs/assets/characters/why.svg" height="64" align="absmiddle" alt=""> Diferenciais

- **Só API oficial.** Usa a Cloud API da Meta, não sessão por QR code.
- **Feito para agentes.** As descrições ensinam ao modelo a regra das 24 horas, os erros voltam com dicas claras (por exemplo, *"131047: use um modelo"*) e a caixa de entrada diz se ainda dá para responder livremente.
- **Travas de segurança:**
  - lista de números permitidos;
  - limite de envios por minuto;
  - modo de teste (dry run);
  - verificação da assinatura do webhook.

  Um agente em loop não consegue mandar spam nem derrubar a qualidade do seu número.
- **Mão dupla.** O webhook opcional recebe as mensagens e os status de entrega.
- **Nível produção:**
  - descadastro automático quando o cliente responde STOP, PARAR ou SAIR (em 6 idiomas);
  - nada de mensagem duplicada quando o agente tenta de novo;
  - chave de idempotência opcional (`idempotency_key`): a mesma chave sai no máximo uma vez, mesmo com novas tentativas ou reinício;
  - envio sem resposta da Meta vira "entrega incerta": o servidor não reenvia sozinho e bloqueia o reenvio igual até alguém conferir;
  - validação do template antes de enviar;
  - novas tentativas com espera crescente quando a Meta limita;
  - log de auditoria;
  - modo remoto por HTTP com token e imagem Docker.
- **Zero infraestrutura.** Roda com `npx`.

## <img src="docs/assets/characters/rocket.svg" height="64" align="absmiddle" alt=""> Como começar

1. Em [Meta for Developers](https://developers.facebook.com/apps), crie um app do tipo **Business** e adicione o produto **WhatsApp**. Em **WhatsApp > Configuração da API** você encontra o *ID do número*, o *ID da conta do WhatsApp Business* e o *token de acesso*. Para produção, gere um token permanente com um Usuário do Sistema.
2. Configure no seu cliente MCP:

```json
{
  "mcpServers": {
    "whatsapp": {
      "command": "npx",
      "args": ["-y", "github:kallebesiqueira-dev/whatsapp-cloud-mcp"],
      "env": {
        "WHATSAPP_ACCESS_TOKEN": "EAAG...",
        "WHATSAPP_PHONE_NUMBER_ID": "1234567890",
        "WHATSAPP_BUSINESS_ACCOUNT_ID": "9876543210",
        "WHATSAPP_ALLOWED_RECIPIENTS": "+5575999990000"
      }
    }
  }
}
```

3. Para receber mensagens (opcional), defina `WHATSAPP_WEBHOOK_PORT`, `WHATSAPP_APP_SECRET` e `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, exponha a porta com `cloudflared` ou `ngrok` e cadastre `https://<seu-tunel>/webhook` no painel da Meta, assinando o campo `messages`.

A lista completa de ferramentas, variáveis e diagramas (sequência, arquitetura e janela de 24h) está no [README em inglês](README.md#-tools).

## <img src="docs/assets/characters/how.svg" height="64" align="absmiddle" alt=""> Como funciona

<p align="center"><img src="docs/assets/architecture.gif" alt="Arquitetura animada: o pedido passa pelo agente, pelas travas de segurança, pela Meta até o cliente e volta pelo webhook assinado; um STOP bloqueia o número" width="960"><br><sub>▶️ <a href="docs/assets/architecture.mp4">Ver a animação em HD (MP4)</a></sub></p>

```mermaid
sequenceDiagram
    autonumber
    actor V as Você
    participant A as Agente de IA
    participant M as whatsapp-cloud-mcp
    participant G as API da Meta
    participant C as WhatsApp do cliente
    V->>A: "Manda o lembrete pra Ana"
    A->>M: send_template(...)
    M->>M: lista de permitidos + limite por minuto
    M->>G: POST /messages
    G->>C: Mensagem entregue
    C-->>G: Resposta da Ana
    G->>M: Webhook assinado
    A->>M: get_messages()
    M-->>A: resposta + janela de 24h aberta
```

## <img src="docs/assets/characters/clock.svg" height="64" align="absmiddle" alt=""> A regra das 24 horas

A empresa só pode mandar mensagens **livres** (texto, mídia, botões, listas) até **24 horas depois da última mensagem do cliente**. Fora dessa janela, ou para iniciar uma conversa, é obrigatório usar um **modelo aprovado**.

Fora da janela, o servidor **não troca para um modelo sozinho**: devolve o erro 131047 com a dica, e o agente (e quem aprova) escolhe o modelo. Qual modelo, idioma e valores usar, e se um modelo de marketing (pago) faz sentido, é decisão do negócio.

## <img src="docs/assets/characters/responsibly.svg" height="64" align="absmiddle" alt=""> Use com responsabilidade

Só mande mensagens para quem aceitou receber. O WhatsApp acompanha a qualidade do número, e denúncias de spam levam a limitação ou bloqueio.

## <img src="docs/assets/characters/license.svg" height="64" align="absmiddle" alt=""> Licença

MIT © [Kallebe Gallo](https://github.com/kallebesiqueira-dev)

<p align="center"><img src="docs/assets/anim/divider.svg" width="900" alt=""></p>
<p align="center"><img src="docs/assets/anim/footer.svg" width="900" alt=""></p>
