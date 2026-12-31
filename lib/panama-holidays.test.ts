import { describe, expect, it } from "vitest";
import { PANAMA_HOLIDAYS, hasHolidaysForYear, isPanamaHoliday } from "@/lib/panama-holidays";
import { panamaDateParts, panamaMidnight, nowInPanama } from "@/lib/pay-date";

describe("Panama holidays", () => {
  it("has next year's dates (add them to lib/panama-holidays.ts when this fails)", () => {
    const nextYear = panamaDateParts(nowInPanama()).year + 1;
    expect(hasHolidaysForYear(nextYear)).toBe(true);
  });

  it("covers 2026 through 2028", () => {
    expect([2026, 2027, 2028].every(hasHolidaysForYear)).toBe(true);
  });

  it("knows fixed holidays, Carnival Tuesday and Good Friday", () => {
    expect(isPanamaHoliday(panamaMidnight(2027, 1, 9))).toBe(true);
    expect(isPanamaHoliday(panamaMidnight(2027, 2, 9))).toBe(true); // Carnival Tuesday
    expect(isPanamaHoliday(panamaMidnight(2027, 3, 26))).toBe(true); // Good Friday
    expect(isPanamaHoliday(panamaMidnight(2028, 2, 29))).toBe(true); // Carnival Tuesday, leap year
    expect(isPanamaHoliday(panamaMidnight(2027, 11, 10))).toBe(true);
    expect(isPanamaHoliday(panamaMidnight(2027, 2, 10))).toBe(false); // Ash Wednesday
    expect(isPanamaHoliday(panamaMidnight(2027, 12, 24))).toBe(false);
  });

  it("includes the Monday a Sunday holiday moves to (Labor Code art. 47)", () => {
    expect(isPanamaHoliday(panamaMidnight(2026, 12, 21))).toBe(true); // Dec 20, 2026 is a Sunday
    expect(isPanamaHoliday(panamaMidnight(2027, 11, 29))).toBe(true); // Nov 28, 2027
    expect(isPanamaHoliday(panamaMidnight(2028, 1, 10))).toBe(true); // Jan 9, 2028
    expect(isPanamaHoliday(panamaMidnight(2028, 11, 6))).toBe(true); // Nov 5, 2028
  });

  it("is sorted and has no duplicates within a year", () => {
    for (const dates of Object.values(PANAMA_HOLIDAYS)) {
      expect([...dates].sort()).toEqual(dates);
      expect(new Set(dates).size).toBe(dates.length);
    }
  });

  it("treats a year with no data as having no holidays", () => {
    expect(hasHolidaysForYear(2035)).toBe(false);
    expect(isPanamaHoliday(panamaMidnight(2035, 1, 9))).toBe(false);
  });
});
