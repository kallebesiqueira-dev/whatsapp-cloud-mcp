import { JsonlFile } from "./jsonl.js";
import { contactKey } from "./phone.js";

/**
 * Keywords that mean "stop messaging me", in the languages this server is most
 * used with (EN, PT, ES, IT, DE, FR). Matched against the whole message, trimmed
 * and case/accent-insensitive, so "Parar!" counts but "não pare de mandar" doesn't.
 *
 * Words like "cancel", "cancelar" or "annulla" are deliberately left out: a customer
 * who answers an appointment reminder with "Cancelar" wants to cancel the booking,
 * not to stop hearing from the business. Add your own with WHATSAPP_OPTOUT_KEYWORDS.
 */
export const DEFAULT_KEYWORDS = [
  "stop", "unsubscribe", "opt out", "optout", "stop all", "stop messages",
  "parar", "sair", "descadastrar", "nao quero receber", "nao quero mais receber", "parar mensagens",
  "baja", "darme de baja", "no quiero recibir",
  "basta", "disiscrivimi", "non voglio ricevere",
  "abmelden", "stopp",
  "arret", "arreter", "desabonner", "se desabonner",
];

/** Words that lift an opt-out. Only read when the contact is opted out, so "voltar" elsewhere means nothing. */
export const OPT_IN_KEYWORDS = [
  "start", "unstop", "resume", "subscribe",
  "voltar", "quero voltar", "voltar a receber", "quero receber", "reativar",
  "reanudar", "quiero recibir",
  "riprendi", "riattiva", "voglio ricevere",
  "starten", "fortsetzen",
  "reprendre", "reactiver",
];

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function createOptOutMatcher(extra: string[] = []): (text: string) => boolean {
  const set = new Set([...DEFAULT_KEYWORDS, ...extra].map(normalize).filter(Boolean));
  return (text) => set.has(normalize(text));
}

const defaultMatcher = createOptOutMatcher();

export function isOptOutMessage(text: string): boolean {
  return defaultMatcher(text);
}

const optInWords = new Set(OPT_IN_KEYWORDS.map(normalize));

export function isOptInMessage(text: string): boolean {
  return optInWords.has(normalize(text));
}

export interface OptOutEntry {
  contact: string;
  at: number;
  reason: string;
}

type OptOutRecord = OptOutEntry & { removed?: boolean };

/** People who asked not to be contacted. Persisted as JSON lines when a file is given. */
export class SuppressionList {
  private entries = new Map<string, OptOutRecord>();
  private readonly file: JsonlFile | null;
  private unsaved: OptOutRecord[] = [];
  /** Runs before every lookup, so opt-outs received elsewhere are known first. */
  beforeRead: (() => void) | null = null;

  constructor(file: string | null = null) {
    this.file = file ? new JsonlFile(file) : null;
    this.sync();
  }

  private sync(): void {
    this.beforeRead?.();
    for (const r of this.file?.readNew<OptOutRecord>() ?? []) {
      if (typeof r?.contact !== "string") continue;
      const contact = contactKey(r.contact);
      this.entries.set(contact, { ...r, contact });
    }
  }

  private write(record: OptOutRecord): void {
    // Memory first: even if the disk is full, this run must respect the opt-out.
    this.entries.set(record.contact, record);
    if (this.file) this.unsaved.push(record);
    this.save();
  }

  /** Throws when the disk refuses; what is left is saved by the next call (Meta redelivers the event). */
  private save(): void {
    while (this.unsaved.length) {
      this.file!.append(this.unsaved[0]);
      this.unsaved.shift();
    }
  }

  has(contact: string): boolean {
    this.sync();
    const entry = this.entries.get(contactKey(contact));
    return entry != null && !entry.removed;
  }

  /** When this contact last opted out or back in (0 = never). */
  changedAt(contact: string): number {
    this.sync();
    return this.entries.get(contactKey(contact))?.at ?? 0;
  }

  add(contact: string, reason: string, at = Date.now()): OptOutEntry {
    this.sync();
    const key = contactKey(contact);
    const existing = this.entries.get(key);
    if (existing && !existing.removed) {
      this.save();
      return existing;
    }
    const entry = { contact: key, at, reason };
    this.write(entry);
    return entry;
  }

  /** Only the contact's own message may lead here: no tool lets an agent undo an opt-out. */
  remove(contact: string, reason: string, at = Date.now()): void {
    if (this.has(contact)) this.write({ contact: contactKey(contact), at, reason, removed: true });
  }

  list(): OptOutEntry[] {
    this.sync();
    return [...this.entries.values()].filter((e) => !e.removed).sort((a, b) => b.at - a.at);
  }
}

interface OptOutEvent {
  type: string;
  from?: string;
  userId?: string | null;
  kind?: string;
  text?: string;
  timestamp?: number;
}

export interface OptOutHandlerOptions {
  onOptIn?: (contact: string) => void;
  /** Other keys the same person is known by (phone number and user id). */
  identities?: (contact: string) => Iterable<string>;
}

/**
 * Turns incoming webhook events into opt-outs, and lifts them when the person asks to
 * come back. Only typed text counts: tapping a button or list row titled "Stop" that the
 * agent offered is a menu choice, not a request to be left alone.
 */
export function createOptOutHandler(
  suppression: SuppressionList,
  isOptOut: (text: string) => boolean,
  onOptOut: (contact: string) => void = () => {},
  options: OptOutHandlerOptions = {},
): (events: OptOutEvent[]) => void {
  return (events) => {
    for (const e of events) {
      if (e.type !== "message" || !e.from) continue;
      const at = e.timestamp ?? Date.now();
      const ids = new Set([contactKey(e.from), ...(e.userId ? [e.userId] : []), ...(options.identities?.(e.from) ?? [])]);
      const blocked = [...ids].filter((id) => suppression.has(id));
      const text = e.kind === "text" ? (e.text ?? "") : "";
      // Deliveries can arrive late or twice: an old STOP must not undo a newer "start", nor the reverse.
      const latest = [...ids].every((id) => suppression.changedAt(id) <= at);

      if (latest && isOptOut(text)) {
        for (const id of ids) suppression.add(id, `replied "${text.slice(0, 40)}"`, at);
        if (blocked.length === 0) onOptOut(contactKey(e.from));
      } else if (latest && blocked.length > 0 && isOptInMessage(text)) {
        for (const id of ids) suppression.remove(id, `replied "${text.slice(0, 40)}"`, at);
        options.onOptIn?.(contactKey(e.from));
      } else if (blocked.length > 0 && blocked.length < ids.size) {
        // Opted out under one identity, now seen with another: the block follows the person.
        for (const id of ids) suppression.add(id, "same person as an opted-out contact", suppression.changedAt(blocked[0]));
      }
    }
  };
}
