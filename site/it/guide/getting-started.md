# <img class="char" src="/char-rocket.svg" alt=""> Per iniziare

Da zero al primo messaggio in tre passi.

::: tip Vuoi solo provare? Usa la demo
`claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo` parte con quattro contatti simulati: senza account Meta, senza token e senza inviare nulla. Chiedi all'agente di controllare la casella, guardare la foto di Ana e risponderle.
:::

## 1. Ottieni le credenziali della Cloud API

1. Su [Meta for Developers](https://developers.facebook.com/apps) crea un'app di tipo **Business** e aggiungi il prodotto **WhatsApp**.
2. In **WhatsApp → Configurazione API** copia l'**ID del numero di telefono** e l'**ID dell'account WhatsApp Business** (WABA) e genera un **token di accesso**.
3. Per la produzione crea un **Utente di sistema** nelle Impostazioni business e genera un token permanente con i permessi `whatsapp_business_messaging` e `whatsapp_business_management`. Il token della pagina di configurazione scade dopo 24 ore.

::: tip Numero di prova gratuito
Ogni app Meta ha un numero di prova che può scrivere fino a 5 numeri verificati. È perfetto per provare prima di collegare il tuo numero reale.
:::

## 2. Aggiungi il server al tuo client

In Claude Desktop apri `claude_desktop_config.json` e aggiungi:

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
        "WHATSAPP_ALLOWED_RECIPIENTS": "+393330000000",
        "WHATSAPP_DRY_RUN": "true"
      }
    }
  }
}
```

Riavvia il client. Claude Code, Cursor, VS Code e i server remoti sono in [Configurazione dei client](/guide/clients) (in inglese).

::: warning Inizia in modalità di prova
Con `WHATSAPP_DRY_RUN=true` ogni invio restituisce il JSON esatto che *verrebbe* inviato e nulla esce dal tuo computer. Togli la riga quando vuoi inviare davvero. Durante le prove lascia in `WHATSAPP_ALLOWED_RECIPIENTS` solo il tuo numero.
:::

## 3. Prova

Prima controlla la configurazione con le stesse variabili: `npx -y @kallebegallo/whatsapp-cloud-mcp doctor`. Verifica token, numero, modelli, webhook e file, e spiega come correggere.

Chiedi all'agente:

> *Controlla la qualità del mio numero WhatsApp ed elenca i miei modelli approvati.*

Poi:

> *Manda il modello hello_world al +39 333 000 0000.*

L'agente usa `get_phone_info`, `list_templates` e `send_template`. In modalità di prova vedi il JSON; senza, ricevi l'id del messaggio (`wamid...`) e il messaggio arriva.

## Passi successivi

- Per far leggere le risposte all'agente: [Ricevere messaggi](/guide/webhook) (in inglese).
- Quando si può scrivere liberamente: [Modelli e finestra di 24 ore](./templates).
- Prima di scrivere ai clienti: [Protezioni](/guide/guardrails) e [Messa in produzione](/guide/deployment).
