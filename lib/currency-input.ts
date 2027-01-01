/**
 * Shared math for CurrencyInput's implicit-decimal entry: every keystroke
 * is a digit appended to an integer number of cents (never a free-typed
 * decimal), so $1,250.50 is reached by typing "125050" -- the last two
 * digits are always cents. Kept here, not inline in the component, so the
 * arithmetic is independently unit-testable without rendering anything.
 */

// Matches decimalString's own cap (lib/validations/shared.ts): up to 10
// integer digits + 2 decimal digits, so a value built up here can never
// overflow a Decimal(12,2) column.
export const MAX_CURRENCY_DIGITS = 12;

/** Strips everything but 0-9, then keeps only the rightmost MAX_CURRENCY_DIGITS -- typing past the cap drops the oldest (leftmost) digit, same as a register rolling over, rather than silently refusing new input. */
export function digitsFromRawInput(raw: string): string {
  const digitsOnly = raw.replace(/\D/g, "");
  return digitsOnly.slice(-MAX_CURRENCY_DIGITS);
}

/** "45.5", "45.50", "45", "" -> integer cents (4550, 4550, 4500, 0). Rounds rather than truncates, so a stray third decimal digit from outside data never silently loses a cent. */
export function decimalStringToCents(value: string): number {
  const n = Number(value);
  if (!value || Number.isNaN(n)) return 0;
  return Math.round(n * 100);
}

/** Integer cents -> the app's existing "1234.56" storage/submission format. */
export function centsToDecimalString(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Integer cents -> what the input displays while typing: thousands separators, always exactly two decimals, no currency symbol (the field's own label already says "(USD)"). 125050 -> "1,250.50". */
export function centsToDisplay(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const centsPart = String(cents % 100).padStart(2, "0");
  return `${dollars.toLocaleString("en-US")}.${centsPart}`;
}

/**
 * One keystroke against the current amount. `typed` is the inserted text
 * (null for a delete). `replace` is set for the first keystroke after a
 * focus/tap, when the whole amount counts as selected: a digit starts a
 * new amount and a delete clears it. Otherwise digits append and a delete
 * drops the last digit. Non-digit input leaves the amount unchanged.
 */
export function applyCurrencyKey(
  cents: number | null,
  typed: string | null,
  replace: boolean,
  allowEmpty: boolean,
): number | null {
  const empty = allowEmpty ? null : 0;
  if (typed === null) {
    if (replace || cents === null) return empty;
    const shorter = String(cents).slice(0, -1);
    return shorter === "" ? empty : Number(shorter);
  }
  const digits = typed.replace(/\D/g, "");
  if (!digits) return cents;
  const base = replace || !cents ? "" : String(cents);
  return Number(digitsFromRawInput(base + digits));
}

/**
 * What's being typed, plus its sign. Cents-style typing is unchanged; a
 * minus sign is kept (and refused by validation) rather than silently
 * dropped -- typing "-50" used to land as $0.50.
 */
export interface CurrencyEntry {
  cents: number | null;
  negative: boolean;
}

/** applyCurrencyKey, tracking a typed minus sign. Clearing the amount, or starting a fresh one after a tap, drops the sign. */
export function applyCurrencyEntryKey(
  entry: CurrencyEntry,
  typed: string | null,
  replace: boolean,
  allowEmpty: boolean,
): CurrencyEntry {
  // A minus right after a tap starts a fresh (negative) amount, like a digit would.
  if (replace && typed !== null && typed.includes("-")) {
    const digits = digitsFromRawInput(typed);
    return { cents: digits ? Number(digits) : allowEmpty ? null : 0, negative: true };
  }
  const cents = applyCurrencyKey(entry.cents, typed, replace, allowEmpty);
  const keepsSign = entry.negative && !replace;
  const negative =
    typed === null ? keepsSign && cents !== null && cents !== 0 : typed.includes("-") || keepsSign;
  return { cents, negative };
}

/** The clean decimal string to submit: "12.00", "-0.50", or "" when blank. */
export function currencyEntryValue(entry: CurrencyEntry): string {
  if (entry.cents === null) return "";
  return `${entry.negative ? "-" : ""}${centsToDecimalString(entry.cents)}`;
}

/** What the field shows: "1,250.50", "-0.50", "-" (a sign typed before any digit), or "". */
export function currencyEntryDisplay(entry: CurrencyEntry): string {
  const sign = entry.negative ? "-" : "";
  return entry.cents === null ? sign : `${sign}${centsToDisplay(entry.cents)}`;
}
