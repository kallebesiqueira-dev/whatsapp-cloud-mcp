# <img class="char" src="/char-clock.svg" alt=""> Modelos e janela de 24 horas

O WhatsApp tem uma regra que define tudo o que o agente faz:

> A empresa só pode enviar mensagens **livres** (texto, mídia, botões, listas, localização, reações) até **24 horas depois da última mensagem do cliente**. Para iniciar uma conversa, ou depois de 24 horas sem resposta, é obrigatório usar um **modelo aprovado**.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Fechada
    Fechada --> Aberta: o cliente manda mensagem
    Aberta --> Aberta: o cliente escreve de novo (o prazo recomeça)
    Aberta --> Fechada: 24h sem mensagem do cliente
    Fechada --> Fechada: a empresa usa send_template
```

## Como o servidor ajuda

- Cada ferramenta de mensagem livre avisa na descrição que só funciona dentro da janela.
- Com o webhook ligado, `get_messages` devolve o estado da janela junto com as mensagens, e qualquer envio livre para um contato com a janela fechada volta com um aviso para usar `send_template`.
- Se o agente insistir, a Meta responde o erro **131047** e o servidor acrescenta a dica *use um modelo aprovado*.

## Modelos

Os modelos são criados no WhatsApp Manager ou com `create_template`, e a Meta revisa cada um (normalmente em minutos). Só modelos **APPROVED** podem ser enviados.

Os campos variáveis são numerados, como <code v-pre>Olá {{1}}, seu horário é {{2}}.</code> No envio, `body_params` preenche na ordem:

```json
{
  "to": "+5575999990000",
  "name": "lembrete_horario",
  "language": "pt_BR",
  "body_params": ["Ana", "terça às 14h"]
}
```

Com `WHATSAPP_BUSINESS_ACCOUNT_ID` configurado, o servidor confere antes de enviar se o modelo existe, se está aprovado, se tem a versão no idioma pedido e se a quantidade de valores bate. O erro aparece antes de chegar à Meta.
