/**
 * Normalizes a phone number to the digits-only E.164 form the Cloud API expects
 * ("+55 (75) 99999-0000" -> "5575999990000"). Throws on clearly invalid input.
 */
export function toE164Digits(input: string): string {
  const digits = input.replace(/\D/g, "").replace(/^00/, "");
  if (digits.length < 8 || digits.length > 15) {
    throw new Error(`"${input}" is not a valid phone number. Use international format, e.g. +5575999990000.`);
  }
  return digits;
}

/** Lenient form used for lookups (allowlist, opt-outs, inbox): digits only, without a leading 00. */
export function phoneKey(input: string): string {
  return input.replace(/\D/g, "").replace(/^00/, "");
}
