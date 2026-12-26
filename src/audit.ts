import { appendFileSync } from "node:fs";

export interface AuditRecord {
  at: string;
  action: string;
  to?: string;
  type?: string;
  template?: string;
  messageId?: string | null;
  outcome: "sent" | "dry_run" | "duplicate" | "blocked" | "error" | "uncertain";
  error?: string;
}

/**
 * Append-only record of every outgoing action (JSON lines). Message bodies are
 * deliberately not stored: the log answers "who got what kind of message, when,
 * and did it work" without becoming a copy of customer conversations.
 */
export class AuditLog {
  constructor(private readonly file: string | null) {}

  write(record: Omit<AuditRecord, "at">): void {
    if (!this.file) return;
    try {
      appendFileSync(this.file, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`);
    } catch {
      /* auditing must never break sending */
    }
  }
}
