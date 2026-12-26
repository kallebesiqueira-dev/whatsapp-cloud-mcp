# <img class="char" src="/char-faq.svg" alt=""> FAQ

## Can my number get banned?

The integration uses the official Cloud API, so the integration itself isn't a reason for a ban. What Meta watches is **how** you message: blocks and spam reports lower your quality rating and can limit the number. That's why opt-outs, allowlists and rate limits are built in. Only message people who agreed to hear from you.

## Does it work with a normal WhatsApp (not Business)?

No. The Cloud API needs a number registered on the WhatsApp Business Platform. A number already in use on the WhatsApp Business app has to be migrated, or connected through Meta's coexistence onboarding where it is available. Meta's free test number works for trying it out.

## Why did my message fail with 131047?

More than 24 hours passed since the contact last wrote to you. Send an approved template instead. See [Templates & the 24h window](./templates).

## How much does it cost?

The server is free and open source (MIT). Meta charges per message for some categories (marketing, utility outside the service window, authentication) depending on the country. Check Meta's current pricing for your market.

## Can several agents share one number?

Yes: run the server once in [HTTP mode](./deployment) and point every client at it. Guardrails and the opt-out list are then shared.

## Can it read my old chats?

No. It sees what arrives through the webhook from the moment you turn it on. Searching an existing personal chat history needs a WhatsApp Web bridge, with the ban risk that comes with it.

## A contact replied "Cancelar" and is still getting messages. Is that right?

Yes. "Cancelar" usually means *cancel the appointment*, not *stop messaging me*. Typed stop words such as STOP, PARAR or SAIR opt a contact out. Add your own with `WHATSAPP_OPTOUT_KEYWORDS`, or block a number with `add_opt_out`.

## How do I undo an opt-out added by mistake?

Remove the line from the file set in `WHATSAPP_OPTOUT_FILE` and restart the server. There is no tool for it on purpose: an agent should never be able to re-enable messages for someone who asked to stop.
