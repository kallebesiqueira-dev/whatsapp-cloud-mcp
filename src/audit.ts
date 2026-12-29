import { JsonlFile } from "./jsonl.js";

export interface AuditRecord {
  at: string;
  action: string;
  to?: string;
  type?: string;
  template?: string;
  messageId?: string | null;
  outcome: "sent" | "dry_run" | "duplicate" | "blocked" | "error" | "uncertain" | "unblocked";
  error?: string;
}

/**
 * Append-only record of every outgoing action (JSON lines). Message bodies are
 * deliberately not stored: the log answers "who got what kind of message, when,
 * and did it work" without becoming a copy of customer conversations.
 */
export class AuditLog {
  private readonly file: JsonlFile | null;

  constructor(file: string | null) {
    this.file = file ? new JsonlFile(file) : null;
  }

  write(record: Omit<AuditRecord, "at">): void {
    if (!this.file) return;
    try {
      this.file.append({ at: new Date().toISOString(), ...record });
    } catch {
      /* auditing must never break sending */
    }
  }
}
