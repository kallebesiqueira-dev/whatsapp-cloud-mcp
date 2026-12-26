import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

export interface IdempotencyEntry {
  /** "k:<caller key>" for caller-supplied keys, "f:<sha256>" for content fingerprints. */
  key: string;
  /** sent: Meta accepted it. uncertain: the call timed out or got a 5xx, so it may have been delivered. */
  state: "sent" | "uncertain";
  /** Fingerprint of the message, so a caller key can't be reused for a different message. */
  fingerprint: string;
  messageId: string | null;
  to: string;
  at: number;
  expiresAt: number;
}

/**
 * Remembers which messages went out (or may have), keyed by the caller's
 * idempotency key or by the message's content. Persisted as JSON lines when a
 * file is given, so a restart doesn't forget a send and repeat it.
 *
 * One store per server process: with several replicas behind a load balancer,
 * each has its own file, so route a given caller to one replica or share the file.
 */
export class IdempotencyStore {
  private entries = new Map<string, IdempotencyEntry>();

  constructor(
    private readonly file: string | null = null,
    private readonly now: () => number = Date.now,
  ) {
    if (!file || !existsSync(file)) return;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as IdempotencyEntry & { removed?: boolean };
        if (e.removed) this.entries.delete(e.key);
        else this.entries.set(e.key, e);
      } catch {
        /* skip corrupt line */
      }
    }
    this.prune();
    // Compact on start: keep only live entries.
    try {
      writeFileSync(file, [...this.entries.values()].map((e) => `${JSON.stringify(e)}\n`).join(""));
    } catch {
      /* a read-only file still works for this run */
    }
  }

  private prune(): void {
    const t = this.now();
    for (const [k, e] of this.entries) if (e.expiresAt <= t) this.entries.delete(k);
  }

  private append(record: object): void {
    if (!this.file) return;
    try {
      appendFileSync(this.file, `${JSON.stringify(record)}\n`);
    } catch {
      /* persistence is best effort; memory still protects this run */
    }
  }

  get(key: string): IdempotencyEntry | undefined {
    const e = this.entries.get(key);
    if (e && e.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }

  set(entry: Omit<IdempotencyEntry, "at">): IdempotencyEntry {
    const full = { ...entry, at: this.now() };
    this.entries.set(full.key, full);
    this.append(full);
    return full;
  }

  delete(key: string): void {
    if (!this.entries.delete(key)) return;
    this.append({ key, removed: true });
  }

  size(): number {
    this.prune();
    return this.entries.size;
  }
}

/** Thrown when a send may already have been delivered, or a retry of one is blocked. */
export class UncertainDeliveryError extends Error {
  readonly code = "uncertain_delivery";
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "UncertainDeliveryError";
  }
}
