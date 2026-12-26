import { appendFileSync, existsSync, readFileSync } from "node:fs";

import { phoneKey } from "./phone.js";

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

export interface OptOutEntry {
  contact: string;
  at: number;
  reason: string;
}

/** Numbers that asked not to be contacted. Persisted as JSON lines when a file is given. */
export class SuppressionList {
  private entries = new Map<string, OptOutEntry>();

  constructor(private readonly file: string | null = null) {
    if (file && existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line) as OptOutEntry & { removed?: boolean };
          if (entry.removed) this.entries.delete(entry.contact);
          else this.entries.set(entry.contact, entry);
        } catch {
          /* skip corrupt line */
        }
      }
    }
  }

  has(contact: string): boolean {
    return this.entries.has(phoneKey(contact));
  }

  add(contact: string, reason: string, at = Date.now()): OptOutEntry {
    const digits = phoneKey(contact);
    const existing = this.entries.get(digits);
    if (existing) return existing;
    const entry = { contact: digits, at, reason };
    this.entries.set(digits, entry);
    if (this.file) appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    return entry;
  }

  list(): OptOutEntry[] {
    return [...this.entries.values()].sort((a, b) => b.at - a.at);
  }
}

interface OptOutEvent {
  type: string;
  from?: string;
  kind?: string;
  text?: string;
  timestamp?: number;
}

/**
 * Turns incoming webhook events into opt-outs. Only typed text counts: tapping a
 * button or list row titled "Stop" that the agent offered is a menu choice, not a
 * request to be left alone.
 */
export function createOptOutHandler(
  suppression: SuppressionList,
  isOptOut: (text: string) => boolean,
  onOptOut: (contact: string) => void = () => {},
): (events: OptOutEvent[]) => void {
  return (events) => {
    for (const e of events) {
      if (e.type !== "message" || e.kind !== "text" || !e.from || !e.text || !isOptOut(e.text)) continue;
      if (suppression.has(e.from)) continue;
      suppression.add(e.from, `replied "${e.text.slice(0, 40)}"`, e.timestamp);
      onOptOut(phoneKey(e.from));
    }
  };
}
