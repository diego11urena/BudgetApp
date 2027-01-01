/**
 * Panama's national holidays (días de fiesta o duelo nacional, Código de
 * Trabajo art. 46) as real dates, by year. Used only to predict when a
 * payday that lands on one is paid early (lib/payday-schedule.ts).
 *
 * Each year: Jan 1, Jan 9, Carnival Tuesday, Good Friday, May 1, Nov 3, 4,
 * 5, 10, 28, Dec 8, 20 and 25 -- plus, when one of these falls on a Sunday,
 * the Monday after it (art. 47 moves the day off there). Carnival Tuesday
 * is 47 days before Easter and Good Friday 2 days before.
 *
 * Add the next year before it starts (a test fails once it's missing). A
 * year with no entry falls back to the Sunday rule alone. Days the
 * government moves by decree in a given year have to be added by hand.
 */
export const PANAMA_HOLIDAYS: Record<number, readonly string[]> = {
  2026: [
    "2026-01-01", "2026-01-09", "2026-02-17", "2026-04-03", "2026-05-01",
    "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-10", "2026-11-28",
    "2026-12-08", "2026-12-20", "2026-12-21", "2026-12-25",
  ],
  2027: [
    "2027-01-01", "2027-01-09", "2027-02-09", "2027-03-26", "2027-05-01",
    "2027-11-03", "2027-11-04", "2027-11-05", "2027-11-10", "2027-11-28",
    "2027-11-29", "2027-12-08", "2027-12-20", "2027-12-25",
  ],
  2028: [
    "2028-01-01", "2028-01-09", "2028-01-10", "2028-02-29", "2028-04-14",
    "2028-05-01", "2028-11-03", "2028-11-04", "2028-11-05", "2028-11-06",
    "2028-11-10", "2028-11-28", "2028-12-08", "2028-12-20", "2028-12-25",
  ],
};

const HOLIDAY_SET = new Set(Object.values(PANAMA_HOLIDAYS).flat());

export function hasHolidaysForYear(year: number): boolean {
  return year in PANAMA_HOLIDAYS;
}

/** Whether the Panama calendar day `date` falls on is a holiday. Panama is UTC-5 all year. */
export function isPanamaHoliday(date: Date): boolean {
  return HOLIDAY_SET.has(new Date(date.getTime() - 5 * 3_600_000).toISOString().slice(0, 10));
}
