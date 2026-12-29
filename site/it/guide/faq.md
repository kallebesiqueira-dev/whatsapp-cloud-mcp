# <img class="char" src="/char-faq.svg" alt=""> Domande frequenti

## Il mio numero può essere bloccato?

L'integrazione usa l'API ufficiale, quindi non è di per sé un motivo di blocco. Meta guarda **come** scrivi: blocchi e segnalazioni di spam abbassano la qualità del numero e possono limitarlo. Per questo disiscrizione, elenco dei numeri consentiti e limite al minuto sono già inclusi. Scrivi solo a chi ha accettato di ricevere i tuoi messaggi.

## Funziona con WhatsApp normale?

No. La Cloud API richiede un numero registrato sulla piattaforma WhatsApp Business. Il numero di prova gratuito di Meta va bene per provare.

## Perché ricevo l'errore 131047?

Sono passate più di 24 ore dall'ultimo messaggio del contatto. Usa un modello approvato. Vedi [Modelli e finestra di 24 ore](./templates).

## Quanto costa?

Il server è gratuito e open source (MIT). Meta addebita ogni messaggio consegnato in base alla categoria e al paese. Dal 1° ottobre 2026 sono incluse le risposte libere nella finestra di 24 ore, dopo le prime 1.000 al mese per numero. Consulta i prezzi attuali di Meta.

## Un cliente ha risposto "Annulla" e riceve ancora messaggi. È corretto?

Sì. "Annulla" di solito significa *annulla l'appuntamento*, non *non scrivermi più*. Chi scrive STOP, BASTA o DISISCRIVIMI viene disiscritto. Puoi aggiungere parole con `WHATSAPP_OPTOUT_KEYWORDS` o bloccare un numero con `add_opt_out`.

## Come annullo una disiscrizione fatta per errore?

Se la persona vuole ricevere di nuovo i messaggi, scrive RIATTIVA e il blocco finisce. Per correggere tu un errore, cancella la riga nel file indicato in `WHATSAPP_OPTOUT_FILE` e riavvia il server. Volutamente non esiste uno strumento per farlo: un agente non deve mai poter riattivare i messaggi per chi ha chiesto di smettere.
