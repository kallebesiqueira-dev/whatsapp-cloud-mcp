# <img class="char" src="/char-rocket.svg" alt=""> Como começar

Do zero até a primeira mensagem em três passos.

::: tip Só quer experimentar? Use a demonstração
`claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo` começa com quatro contatos simulados: sem conta na Meta, sem token e sem enviar nada. Peça ao agente para ver a caixa de entrada, olhar a foto da Ana e responder.
:::

## 1. Pegue as credenciais da Cloud API

1. Em [Meta for Developers](https://developers.facebook.com/apps), crie um app do tipo **Business** e adicione o produto **WhatsApp**.
2. Em **WhatsApp → Configuração da API**, copie o **ID do número de telefone** e o **ID da conta do WhatsApp Business** (WABA) e gere um **token de acesso**.
3. Para produção, crie um **Usuário do Sistema** nas Configurações do Negócio e gere um token permanente com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`. O token da tela de configuração expira em 24 horas.

::: tip Número de teste grátis
Todo app da Meta vem com um número de teste que pode enviar mensagens para até 5 números verificados. É perfeito para experimentar antes de ligar o seu número real.
:::

## 2. Adicione o servidor ao seu cliente

No Claude Desktop, abra o `claude_desktop_config.json` e adicione:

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

Reinicie o cliente. Claude Code, Cursor, VS Code e servidores remotos estão em [Configuração dos clientes](/guide/clients) (em inglês).

::: warning Comece no modo de teste
Com `WHATSAPP_DRY_RUN=true`, cada envio devolve o JSON exato que *seria* enviado, e nada sai do seu computador. Tire essa linha quando quiser enviar de verdade. Enquanto testa, deixe `WHATSAPP_ALLOWED_RECIPIENTS` só com o seu número.
:::

## 3. Teste

Primeiro, confira a configuração com as mesmas variáveis: `npx -y @kallebegallo/whatsapp-cloud-mcp doctor`. Ele verifica token, número, modelos, webhook e arquivos, e diz como corrigir.

Peça ao agente:

> *Veja a qualidade do meu número de WhatsApp e liste os meus modelos aprovados.*

Depois:

> *Manda o modelo hello_world para +55 75 99999-0000.*

O agente usa `get_phone_info`, `list_templates` e `send_template`. No modo de teste você vê o JSON; sem ele, recebe o id da mensagem (`wamid...`) e a mensagem chega.

## Próximos passos

- Para o agente ler as respostas: [Recebendo mensagens](/guide/webhook) (em inglês).
- Quando dá para mandar texto livre: [Modelos e janela de 24h](./templates).
- Antes de falar com clientes: [Travas de segurança](/guide/guardrails) e [Implantação](/guide/deployment).
