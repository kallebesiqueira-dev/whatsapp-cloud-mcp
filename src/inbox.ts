import { JsonlFile } from "./jsonl.js";
import { contactKey, isUserId } from "./phone.js";

export type InboxEvent =
  | {
      type: "message";
      id: string;
      /** Phone number as WhatsApp reports it, or the user id when the person hides their number. */
      from: string;
      /** Business-scoped user id, when Meta sent one. */
      userId?: string | null;
      username?: string | null;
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
export type InboxStatus = Extract<InboxEvent, { type: "status" }>;

const MAX_EVENTS = 5000;
const DAY = 24 * 60 * 60 * 1000;

export interface InboxOptions {
  /** Forget events older than this many days (0 = keep the latest 5000). */
  days?: number;
  now?: () => number;
}

/** Received messages and delivery statuses. Optionally persisted as JSON lines, shared between processes. */
export class Inbox {
  private events: InboxEvent[] = [];
  private seen = new Set<string>();
  /** user id -> phone number, for people seen with both. */
  private phones = new Map<string, string>();
  private readonly file: JsonlFile | null;
  private fileLines = 0;
  private syncing = false;
  private readonly now: () => number;
  /** Called with events read from the file (saved earlier, or received by another process). */
  onSynced: ((events: InboxEvent[]) => void) | null = null;

  constructor(file: string | null = null, private readonly options: InboxOptions = {}) {
    this.now = options.now ?? Date.now;
    this.file = file ? new JsonlFile(file) : null;
    this.sync();
  }

  /** Picks up events that another process sharing the file received. */
  sync(): void {
    if (!this.file || this.syncing) return;
    this.syncing = true;
    try {
      const records = this.file.readNew<InboxEvent>();
      this.fileLines += records.length;
      const fresh = records.filter((e) => this.remember(e));
      if (fresh.length) this.onSynced?.(fresh);
    } finally {
      this.syncing = false;
    }
  }

  private key(e: InboxEvent): string {
    return e.type === "message" ? `m:${e.id}` : `s:${e.id}:${e.status}`;
  }

  private remember(event: InboxEvent): boolean {
    if (!event || (event.type !== "message" && event.type !== "status")) return false;
    if (this.options.days && event.timestamp < this.now() - this.options.days * DAY) return false;
    const key = this.key(event);
    if (this.seen.has(key)) return false; // Meta retries deliveries; keep each event once.
    this.seen.add(key);
    this.events.push(event);
    if (event.type === "message" && event.userId && !isUserId(event.from)) this.phones.set(event.userId, event.from);
    // Forget the dedupe keys of dropped events too, or the set grows forever.
    if (this.events.length > MAX_EVENTS) {
      for (const old of this.events.splice(0, this.events.length - MAX_EVENTS)) this.seen.delete(this.key(old));
    }
    return true;
  }

  add(events: InboxEvent[]): void {
    this.sync();
    for (const e of events) {
      if (this.seen.has(this.key(e))) continue;
      // Disk first: if this throws, Meta redelivers the event and it must not look already seen.
      this.file?.append(e);
      this.remember(e);
    }
  }

  /**
   * Drops events past the retention period and shrinks the file to what is still in memory.
   * Only the process that receives the webhook may call it: it is the file's single writer.
   */
  maintain(): void {
    this.sync();
    if (this.options.days) {
      const cutoff = this.now() - this.options.days * DAY;
      this.events = this.events.filter((e) => e.timestamp >= cutoff || (this.seen.delete(this.key(e)), false));
    }
    if (this.file && this.fileLines > this.events.length + (this.options.days ? 0 : MAX_EVENTS)) {
      try {
        this.file.rewrite(this.events);
        this.fileLines = 0; // the next sync reads the new file from the top and counts it again
      } catch {
        /* disk full or read-only: keep the old file and try again later */
      }
    }
  }

  /** Whether an event with this id (a received message, or a delivery status of a send) has arrived. */
  knows(id: string): boolean {
    this.sync();
    return this.events.some((e) => e.id === id);
  }

  /** Every key this person is known by: phone number and user id. */
  identities(contact: string): Set<string> {
    const key = contactKey(contact);
    const ids = new Set([key]);
    for (const [userId, phone] of this.phones) {
      if (userId === key || contactKey(phone) === key) ids.add(userId).add(contactKey(phone));
    }
    return ids;
  }

  private messagesOf(contact?: string, start = 0): InboxMessage[] {
    this.sync();
    const all = (start ? this.events.slice(start) : this.events).filter((e): e is InboxMessage => e.type === "message");
    if (!contact) return all;
    const ids = this.identities(contact);
    return all.filter((e) => ids.has(contactKey(e.from)) || (e.userId != null && ids.has(e.userId)));
  }

  /** Oldest first, by the time the person wrote (deliveries can arrive late or out of order). */
  messages(opts: { from?: string; since?: number; afterId?: string; limit?: number } = {}): InboxMessage[] {
    this.sync();
    // Timestamps are whole seconds, so two messages can tie; arrival order breaks the tie.
    // The id may belong to a sent message, whose delivery statuses carry it into the inbox.
    let start = 0;
    if (opts.afterId) {
      for (let i = this.events.length - 1; i >= 0; i--) {
        if (this.events[i].id === opts.afterId) {
          start = i + 1;
          break;
        }
      }
    }
    return this.messagesOf(opts.from, start)
      .filter((e) => !opts.since || e.timestamp >= opts.since)
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-(opts.limit ?? 20));
  }

  status(messageId: string): InboxStatus[] {
    this.sync();
    return this.events.filter((e): e is InboxStatus => e.type === "status" && e.id === messageId);
  }

  conversations(limit = 20) {
    const map = new Map<
      string,
      { contact: string; username: string | null; name: string | null; lastMessage: string; lastAt: number; count: number }
    >();
    for (const e of this.messagesOf()) {
      const phone = isUserId(e.from) ? this.phones.get(e.from) : e.from;
      const key = contactKey(phone ?? e.from);
      const c = map.get(key) ?? { contact: phone ?? e.from, username: null, name: null, lastMessage: "", lastAt: -1, count: 0 };
      c.count++;
      if (e.timestamp >= c.lastAt) {
        c.lastMessage = e.text;
        c.lastAt = e.timestamp;
        c.name = e.name ?? c.name;
        c.username = e.username ?? c.username;
      }
      c.name ??= e.name;
      map.set(key, c);
    }
    return [...map.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
  }

  /** Free-form messages are only allowed within 24h of the user's last message. */
  windowOpen(contact: string, now = this.now()): { open: boolean; expiresAt: number | null } {
    const last = this.messagesOf(contact).reduce((max, e) => Math.max(max, e.timestamp), 0);
    if (!last) return { open: false, expiresAt: null };
    const expiresAt = last + DAY;
    return { open: now < expiresAt, expiresAt };
  }
}
