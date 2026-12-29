/** Business-scoped user id ("US.13491208655302741918", or "US.ENT.…" for linked portfolios). */
const USER_ID = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/;

/**
 * WhatsApp identifies people who hide their number behind a username with a
 * business-scoped user id (BSUID) instead of a phone number.
 */
export function isUserId(input: string): boolean {
  return USER_ID.test(input.trim());
}

const digitsOf = (input: string) => input.replace(/\D/g, "").replace(/^00/, "");

/**
 * Normalizes a phone number to the digits-only E.164 form the Cloud API expects
 * ("+55 (75) 99999-0000" -> "5575999990000"). Throws on clearly invalid input.
 */
export function toE164Digits(input: string): string {
  const digits = digitsOf(input);
  if (digits.length < 8 || digits.length > 15) {
    throw new Error(`"${input}" is not a valid phone number. Use international format, e.g. +5575999990000.`);
  }
  return digits;
}

/** What to put in the API call: a phone number goes in `to`, a user id goes in `recipient`. */
export function toRecipient(input: string): string {
  return isUserId(input) ? input.trim() : toE164Digits(input);
}

/**
 * One key per person, for lookups only (allowlist, opt-outs, inbox, dedupe). Never send to it.
 *
 * WhatsApp often reports a number differently from how people write it, and treating the two
 * spellings as different people means a STOP that blocks nobody:
 * - Brazil: older mobile accounts come without the ninth digit (557998855745 = 5579998855745).
 * - Mexico: an extra 1 after the country code (5215512345678 = 525512345678).
 * - Argentina: a 9 after the country code (5491123456789 = 541123456789).
 */
export function contactKey(input: string): string {
  if (isUserId(input)) return input.trim();
  const d = digitsOf(input);
  if (/^55\d{2}[6-9]\d{7}$/.test(d)) return `${d.slice(0, 4)}9${d.slice(4)}`;
  if (/^521\d{10}$/.test(d)) return `52${d.slice(3)}`;
  if (/^549\d{10}$/.test(d)) return `54${d.slice(3)}`;
  return d;
}
