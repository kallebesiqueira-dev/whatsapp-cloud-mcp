# <img class="char" src="/char-faq.svg" alt=""> Perguntas frequentes

## Meu número pode ser banido?

A integração usa a API oficial, então ela em si não é motivo de banimento. O que a Meta acompanha é **como** você manda mensagens: bloqueios e denúncias de spam baixam a qualidade do número e podem limitá-lo. Por isso o descadastro, a lista de permitidos e o limite por minuto já vêm prontos. Só mande mensagem para quem aceitou receber.

## Funciona com o WhatsApp comum?

Não. A Cloud API precisa de um número registrado na plataforma do WhatsApp Business. O número de teste grátis da Meta serve para experimentar.

## Por que deu erro 131047?

Passaram mais de 24 horas desde a última mensagem do contato. Use um modelo aprovado. Veja [Modelos e janela de 24h](./templates).

## Quanto custa?

O servidor é gratuito e de código aberto (MIT). A Meta cobra por mensagem em algumas categorias, conforme o país. Consulte a tabela de preços atual da Meta.

## Um cliente respondeu "Cancelar" e continua recebendo mensagens. Está certo?

Sim. "Cancelar" normalmente quer dizer *cancelar o horário*, não *parar de receber mensagens*. Quem escreve STOP, PARAR ou SAIR é descadastrado. Você pode acrescentar palavras com `WHATSAPP_OPTOUT_KEYWORDS` ou bloquear um número com `add_opt_out`.

## Como desfaço um descadastro feito por engano?

Apague a linha no arquivo definido em `WHATSAPP_OPTOUT_FILE` e reinicie o servidor. De propósito, não existe ferramenta para isso: um agente nunca deve conseguir voltar a mandar mensagens para quem pediu para parar.
