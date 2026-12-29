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

## <img src="docs/assets/characters/bolt.svg" height="64" align="absmiddle" alt=""> Teste em 30 segundos

Sem conta na Meta, sem token, e nada sai do seu computador:

```bash
claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo
```

Em outro cliente, use `npx` com `["-y", "@kallebegallo/whatsapp-cloud-mcp", "--demo"]`, sem `env`. Depois peça:

> *"Veja minha caixa de entrada do WhatsApp. Olhe a foto que a Ana mandou, responda e espere a resposta dela."*

| Contato da demonstração | O que mostra |
|---|---|
| **Ana** | Mandou uma foto que o agente consegue ver |
| **Leo** | Esconde o telefone atrás de um nome de usuário |
| **Giulia** | Escreveu há 30 horas: texto livre falha, só modelo funciona |
| **Marco** | Responde STOP a tudo e fica bloqueado dali em diante |

Os contatos são simulados, mas as travas de segurança são as de verdade.

## <img src="docs/assets/characters/why.svg" height="64" align="absmiddle" alt=""> Diferenciais

- **Só API oficial.** Usa a Cloud API da Meta, não sessão por QR code.
- **Feito para agentes.** As descrições ensinam ao modelo a regra das 24 horas, os erros voltam com dicas claras (por exemplo, *"131047: use um modelo"*) e a caixa de entrada diz se ainda dá para responder livremente.
- **Travas de segurança:**
  - lista de números permitidos;
  - limite de envios por minuto;
  - modo de teste (dry run);
  - verificação da assinatura do webhook.

  Um agente em loop não consegue mandar spam nem derrubar a qualidade do seu número.
- **O agente vê e espera.** Com `view_media` ele olha a foto que o cliente mandou; com `wait_for_reply` ele espera a pessoa responder.
- **O 9 do celular não atrapalha.** O WhatsApp entrega muitos números brasileiros sem o nono dígito, e quem usa nome de usuário pode chegar sem número nenhum. O servidor reconhece a mesma pessoa nos dois casos, então o PARAR sempre bloqueia o contato certo.
- **Mão dupla.** O webhook opcional recebe as mensagens e os status de entrega.
- **Nível produção:**
  - descadastro automático quando o cliente responde STOP, PARAR ou SAIR (em 6 idiomas); só a própria pessoa desfaz, escrevendo VOLTAR;
  - arquivos de mensagens que só o seu usuário pode ler, com prazo de retenção opcional (`WHATSAPP_INBOX_DAYS`);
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
      "args": ["-y", "@kallebegallo/whatsapp-cloud-mcp"],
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

3. Confira tudo com `npx -y @kallebegallo/whatsapp-cloud-mcp doctor`, usando as mesmas variáveis. Ele verifica token, número, modelos, webhook e arquivos, e diz como corrigir. Não envia mensagens nem mostra segredos.
4. Para receber mensagens (opcional), defina `WHATSAPP_WEBHOOK_PORT`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` e `WHATSAPP_OPTOUT_FILE`, exponha a porta com `cloudflared` ou `ngrok` e cadastre `https://<seu-tunel>/webhook` no painel da Meta, assinando o campo `messages`.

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
