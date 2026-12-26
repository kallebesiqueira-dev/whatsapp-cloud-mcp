import { appendFileSync, existsSync, readFileSync } from "node:fs";

/**
 * Keywords that mean "stop messaging me", in the languages this server is most
 * used with (EN, PT, ES, IT, DE, FR). Matched against the whole message, trimmed
 * and case/accent-insensitive, so "Parar!" counts but "não pare de mandar" doesn't.
 */
const KEYWORDS = [
  "stop", "unsubscribe", "cancel", "opt out", "optout", "end", "quit",
  "parar", "pare", "sair", "cancelar", "descadastrar", "remover", "nao quero",
  "baja", "darme de baja", "detener",
  "basta", "annulla", "cancellami", "disiscrivimi",
  "abmelden", "stopp",
  "arret", "arreter", "desabonner",
];

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const KEYWORD_SET = new Set(KEYWORDS.map(normalize));

export function isOptOutMessage(text: string): boolean {
  return KEYWORD_SET.has(normalize(text));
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
    return this.entries.has(contact.replace(/\D/g, ""));
  }

  add(contact: string, reason: string, at = Date.now()): OptOutEntry {
    const digits = contact.replace(/\D/g, "");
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
