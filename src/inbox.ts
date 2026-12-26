import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { phoneKey } from "./phone.js";

export type InboxEvent =
  | {
      type: "message";
      id: string;
      from: string;
      name: string | null;
      kind: string;
      text: string;
      mediaId: string | null;
      replyTo: string | null;
      timestamp: number;
    }
  | {
      type: "status";
      id: string;
      recipient: string;
      status: string;
      error: string | null;
      timestamp: number;
    };

export type InboxMessage = Extract<InboxEvent, { type: "message" }>;

const MAX_EVENTS = 5000;

/** Received messages and delivery statuses, newest last. Optionally persisted as JSON lines. */
export class Inbox {
  private events: InboxEvent[] = [];
  private seen = new Set<string>();

  constructor(private readonly file: string | null = null) {
    if (file && existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          this.push(JSON.parse(line) as InboxEvent, false);
        } catch {
          /* skip corrupt line */
        }
      }
    }
  }

  private key(e: InboxEvent): string {
    return e.type === "message" ? `m:${e.id}` : `s:${e.id}:${e.status}`;
  }

  private push(event: InboxEvent, persist: boolean): void {
    const key = this.key(event);
    if (this.seen.has(key)) return; // Meta retries deliveries; keep each event once.
    this.seen.add(key);
    this.events.push(event);
    if (this.events.length > MAX_EVENTS) {
      // Forget the dedupe keys of dropped events too, or the set grows forever.
      for (const old of this.events.splice(0, this.events.length - MAX_EVENTS)) this.seen.delete(this.key(old));
    }
    if (persist && this.file) appendFileSync(this.file, `${JSON.stringify(event)}\n`);
  }

  add(events: InboxEvent[]): void {
    for (const e of events) this.push(e, true);
  }

  messages(opts: { from?: string; since?: number; limit?: number } = {}): InboxMessage[] {
    const from = opts.from ? phoneKey(opts.from) : undefined;
    const list = this.events.filter(
      (e): e is InboxMessage =>
        e.type === "message" && (!from || e.from === from) && (!opts.since || e.timestamp >= opts.since),
    );
    return list.slice(-(opts.limit ?? 20));
  }

  status(messageId: string): Extract<InboxEvent, { type: "status" }>[] {
    return this.events.filter((e): e is Extract<InboxEvent, { type: "status" }> => e.type === "status" && e.id === messageId);
  }

  conversations(limit = 20) {
    const map = new Map<string, { contact: string; name: string | null; lastMessage: string; lastAt: number; count: number }>();
    for (const e of this.events) {
      if (e.type !== "message") continue;
      const c = map.get(e.from) ?? { contact: e.from, name: e.name, lastMessage: "", lastAt: 0, count: 0 };
      c.count++;
      c.lastMessage = e.text;
      c.lastAt = e.timestamp;
      c.name = e.name ?? c.name;
      map.set(e.from, c);
    }
    return [...map.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
  }

  /** Free-form messages are only allowed within 24h of the user's last message. */
  windowOpen(contact: string, now = Date.now()): { open: boolean; expiresAt: number | null } {
    const digits = phoneKey(contact);
    const last = [...this.events].reverse().find((e) => e.type === "message" && e.from === digits);
    if (!last) return { open: false, expiresAt: null };
    const expiresAt = last.timestamp + 24 * 60 * 60 * 1000;
    return { open: now < expiresAt, expiresAt };
  }
}
