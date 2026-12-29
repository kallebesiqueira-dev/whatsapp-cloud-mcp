<div align="center">

<img src="docs/assets/anim/header.svg" alt="whatsapp-cloud-mcp" width="900">

<img src="docs/assets/anim/typing-it.svg" alt="" width="760">

<sub>🇺🇸 <a href="README.md">English</a> · 🇧🇷 <a href="README.pt-BR.md">Português</a> · 🇮🇹 <a href="README.it.md">Italiano</a></sub>

**Dai a Claude, Cursor e a qualsiasi agente IA compatibile con MCP un vero numero WhatsApp Business.**

</div>

Server [MCP](https://modelcontextprotocol.io) per l'**API ufficiale di WhatsApp Business (Cloud API di Meta)**. Il tuo agente invia messaggi, modelli (template), media, pulsanti e liste, legge i messaggi ricevuti e gestisce i modelli. Nessuna automazione non ufficiale di WhatsApp Web: il tuo numero non rischia il blocco.

<p align="center"><img src="docs/assets/demo.gif" alt="Demo: l'agente invia un promemoria su WhatsApp, legge la risposta e propone nuovi orari" width="900"></p>

<p align="center"><sub>▶️ <a href="docs/assets/demo.mp4">Guarda il video in HD (MP4)</a> · 📖 <a href="https://kallebesiqueira-dev.github.io/whatsapp-cloud-mcp/it/">Documentazione</a></sub></p>

```
Tu: "Manda ad Anna il promemoria per l'appuntamento di domani alle 14"
Claude → list_templates → send_template(to: +39333..., name: "promemoria", body_params: ["Anna", "domani 14:00"])
✅ Inviato (wamid.HBgM...)
```

## <img src="docs/assets/characters/bolt.svg" height="64" align="absmiddle" alt=""> Provalo in 30 secondi

Senza account Meta, senza token, e nulla esce dal tuo computer:

```bash
claude mcp add whatsapp-demo -- npx -y @kallebegallo/whatsapp-cloud-mcp --demo
```

Con un altro client usa `npx` con `["-y", "@kallebegallo/whatsapp-cloud-mcp", "--demo"]`, senza `env`. Poi chiedi:

> *"Controlla la mia casella WhatsApp. Guarda la foto che ha mandato Ana, rispondile e aspetta la sua risposta."*

| Contatto demo | Cosa mostra |
|---|---|
| **Ana** | Ha mandato una foto che l'agente può guardare |
| **Leo** | Nasconde il telefono dietro un nome utente |
| **Giulia** | Ha scritto 30 ore fa: il testo libero fallisce, serve un modello |
| **Marco** | Risponde STOP a tutto e da lì in poi è bloccato |

I contatti sono simulati, ma le protezioni sono quelle vere.

## <img src="docs/assets/characters/why.svg" height="64" align="absmiddle" alt=""> Perché questo

- **Solo API ufficiale.** Usa la Cloud API di Meta, non una sessione tramite QR code.
- **Pensato per gli agenti.** Le descrizioni insegnano al modello la regola delle 24 ore, gli errori tornano con suggerimenti chiari (per esempio *"131047: usa un modello"*) e la casella in arrivo dice se puoi ancora rispondere liberamente.
- **Protezioni integrate:**
  - elenco dei numeri consentiti;
  - limite di invii al minuto;
  - modalità di prova (dry run);
  - verifica della firma del webhook.

  Un agente in loop non può fare spam né rovinare la qualità del tuo numero.
- **L'agente vede e aspetta.** Con `view_media` guarda la foto inviata dal cliente; con `wait_for_reply` aspetta che la persona risponda.
- **Una persona è una persona.** WhatsApp può indicare lo stesso contatto con numeri scritti in modo diverso, o senza numero se usa un nome utente. Il server lo riconosce, così uno STOP blocca sempre il contatto giusto.
- **Bidirezionale.** Il webhook opzionale riceve i messaggi e gli stati di consegna.
- **Pronto per la produzione:**
  - disiscrizione automatica quando il cliente risponde STOP, BASTA o DISISCRIVIMI (in 6 lingue); solo la persona stessa può annullarla, scrivendo RIATTIVA;
  - file dei messaggi leggibili solo dal tuo utente, con conservazione limitata opzionale (`WHATSAPP_INBOX_DAYS`);
  - nessun messaggio doppio quando l'agente riprova;
  - chiave di idempotenza opzionale (`idempotency_key`): la stessa chiave parte al massimo una volta, anche dopo nuovi tentativi o un riavvio;
  - un invio senza risposta da Meta diventa "consegna incerta": il server non lo ripete da solo e blocca il reinvio identico finché qualcuno non controlla;
  - convalida del modello prima dell'invio;
  - nuovi tentativi con attesa crescente quando Meta limita;
  - registro di audit;
  - modalità remota via HTTP con token e immagine Docker.
- **Zero infrastruttura.** Si avvia con `npx`.

## <img src="docs/assets/characters/rocket.svg" height="64" align="absmiddle" alt=""> Per iniziare

1. Su [Meta for Developers](https://developers.facebook.com/apps) crea un'app di tipo **Business** e aggiungi il prodotto **WhatsApp**. In **WhatsApp > Configurazione API** trovi l'*ID del numero*, l'*ID dell'account WhatsApp Business* e il *token di accesso*. Per la produzione genera un token permanente con un Utente di sistema.
2. Configuralo nel tuo client MCP:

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
        "WHATSAPP_ALLOWED_RECIPIENTS": "+393330000000"
      }
    }
  }
}
```

3. Controlla tutto con `npx -y @kallebegallo/whatsapp-cloud-mcp doctor`, usando le stesse variabili. Verifica token, numero, modelli, webhook e file, e spiega come correggere. Non invia messaggi e non mostra segreti.
4. Per ricevere i messaggi (opzionale) imposta `WHATSAPP_WEBHOOK_PORT`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` e `WHATSAPP_OPTOUT_FILE`, esponi la porta con `cloudflared` o `ngrok` e registra `https://<tuo-tunnel>/webhook` nel pannello Meta, iscrivendoti al campo `messages`.

L'elenco completo di strumenti, variabili e diagrammi (sequenza, architettura e finestra di 24 ore) è nel [README in inglese](README.md#-tools).

## <img src="docs/assets/characters/how.svg" height="64" align="absmiddle" alt=""> Come funziona

<p align="center"><img src="docs/assets/architecture.gif" alt="Architettura animata: la richiesta passa dall'agente, dalle protezioni e da Meta fino al cliente e torna tramite il webhook firmato; uno STOP blocca il numero" width="960"><br><sub>▶️ <a href="docs/assets/architecture.mp4">Guarda l'animazione in HD (MP4)</a></sub></p>

```mermaid
sequenceDiagram
    autonumber
    actor T as Tu
    participant A as Agente IA
    participant M as whatsapp-cloud-mcp
    participant G as API di Meta
    participant C as WhatsApp del cliente
    T->>A: "Manda il promemoria ad Anna"
    A->>M: send_template(...)
    M->>M: numeri consentiti + limite al minuto
    M->>G: POST /messages
    G->>C: Messaggio consegnato
    C-->>G: Risposta di Anna
    G->>M: Webhook firmato
    A->>M: get_messages()
    M-->>A: risposta + finestra di 24 ore aperta
```

## <img src="docs/assets/characters/clock.svg" height="64" align="absmiddle" alt=""> La regola delle 24 ore

L'azienda può inviare messaggi **liberi** (testo, media, pulsanti, liste) solo entro **24 ore dall'ultimo messaggio del cliente**. Fuori da questa finestra, o per iniziare una conversazione, serve un **modello approvato**.

Fuori dalla finestra il server **non passa a un modello da solo**: restituisce l'errore 131047 con il suggerimento, e l'agente (e chi approva) sceglie il modello. Quale modello, lingua e valori usare, e se un modello di marketing (a pagamento) è opportuno, è una decisione di business.

## <img src="docs/assets/characters/responsibly.svg" height="64" align="absmiddle" alt=""> Usalo con responsabilità

Scrivi solo a chi ha accettato di ricevere i tuoi messaggi. WhatsApp controlla la qualità del numero, e le segnalazioni di spam portano a limitazioni o al blocco.

## <img src="docs/assets/characters/license.svg" height="64" align="absmiddle" alt=""> Licenza

MIT © [Kallebe Gallo](https://github.com/kallebesiqueira-dev)

<p align="center"><img src="docs/assets/anim/divider.svg" width="900" alt=""></p>
<p align="center"><img src="docs/assets/anim/footer.svg" width="900" alt=""></p>
