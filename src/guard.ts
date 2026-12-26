import type { Config } from "./config.js";
import type { SuppressionList } from "./optout.js";

/**
 * Safety rails for agents: an optional recipient allowlist and a per-minute cap,
 * so a looping agent can't spam contacts or burn the number's quality rating.
 */
export class SendGuard {
  private sent: number[] = [];

  constructor(
    private readonly config: Pick<Config, "allowedRecipients" | "maxPerMinute">,
    private readonly now: () => number = Date.now,
    private readonly suppression?: SuppressionList,
  ) {}

  check(to: string): void {
    if (this.suppression?.has(to)) {
      throw new Error(
        `${to} opted out of messages (asked to stop). Sending is blocked to protect the contact and your number's quality rating.`,
      );
    }
    const allow = this.config.allowedRecipients;
    if (allow.length > 0 && !allow.includes(to)) {
      throw new Error(
        `Recipient ${to} is not in WHATSAPP_ALLOWED_RECIPIENTS. Add it there to allow messages to this number.`,
      );
    }
    const limit = this.config.maxPerMinute;
    if (limit > 0) {
      const cutoff = this.now() - 60_000;
      this.sent = this.sent.filter((t) => t > cutoff);
      if (this.sent.length >= limit) {
        throw new Error(
          `Rate limit reached: ${limit} messages per minute (WHATSAPP_MAX_PER_MINUTE). Wait a moment and try again.`,
        );
      }
    }
  }

  record(): void {
    this.sent.push(this.now());
  }
}
