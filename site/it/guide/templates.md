# <img class="char" src="/char-clock.svg" alt=""> Modelli e finestra di 24 ore

WhatsApp ha una regola che guida tutto ciò che fa l'agente:

> L'azienda può inviare messaggi **liberi** (testo, media, pulsanti, liste, posizione, reazioni) solo entro **24 ore dall'ultimo messaggio del cliente**. Per iniziare una conversazione, o dopo 24 ore di silenzio, serve un **modello approvato**.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Chiusa
    Chiusa --> Aperta: il cliente scrive
    Aperta --> Aperta: il cliente scrive di nuovo (il tempo riparte)
    Aperta --> Chiusa: 24 ore senza messaggi del cliente
    Chiusa --> Chiusa: l'azienda usa send_template
```

## Come aiuta il server

- Ogni strumento di messaggio libero dice nella descrizione che funziona solo dentro la finestra.
- Con il webhook attivo, `get_messages` restituisce lo stato della finestra insieme ai messaggi, e ogni invio libero a un contatto con la finestra chiusa torna con un avviso che suggerisce `send_template`.
- Se l'agente insiste, Meta risponde con l'errore **131047** e il server aggiunge il suggerimento *usa un modello approvato*.

## Modelli

I modelli si creano in WhatsApp Manager o con `create_template`, e Meta li approva (di solito in pochi minuti). Si possono inviare solo i modelli **APPROVED**.

I campi variabili sono numerati, come <code v-pre>Ciao {{1}}, il tuo appuntamento è {{2}}.</code> Nell'invio `body_params` li riempie in ordine:

```json
{
  "to": "+393330000000",
  "name": "promemoria_appuntamento",
  "language": "it",
  "body_params": ["Anna", "martedì alle 14:00"]
}
```

Con `WHATSAPP_BUSINESS_ACCOUNT_ID` impostato, il server controlla prima dell'invio che il modello esista, sia approvato, abbia la lingua richiesta e il numero giusto di valori. L'errore compare prima di arrivare a Meta.
