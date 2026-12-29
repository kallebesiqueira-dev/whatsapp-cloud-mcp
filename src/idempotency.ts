import { JsonlFile } from "./jsonl.js";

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
 * Processes on the same machine can share the file and see each other's sends. Replicas on
 * different machines can't, so route a given caller to one replica.
 */
export class IdempotencyStore {
  private entries = new Map<string, IdempotencyEntry>();

  private readonly file: JsonlFile | null;

  constructor(
    file: string | null = null,
    private readonly now: () => number = Date.now,
  ) {
    this.file = file ? new JsonlFile(file) : null;
    const lines = this.sync();
    this.prune();
    // Compact on start: keep only live entries.
    if (this.file && lines > this.entries.size) {
      try {
        this.file.rewrite([...this.entries.values()]);
      } catch {
        /* a read-only file still works for this run */
      }
    }
  }

  private sync(): number {
    const records = this.file?.readNew<IdempotencyEntry & { removed?: boolean }>() ?? [];
    for (const e of records) {
      if (e.removed) this.entries.delete(e.key);
      else this.entries.set(e.key, e);
    }
    return records.length;
  }

  private prune(): void {
    const t = this.now();
    for (const [k, e] of this.entries) if (e.expiresAt <= t) this.entries.delete(k);
  }

  private append(record: object): void {
    if (!this.file) return;
    try {
      this.file.append(record);
    } catch {
      /* persistence is best effort; memory still protects this run */
    }
  }

  get(key: string): IdempotencyEntry | undefined {
    this.sync();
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
