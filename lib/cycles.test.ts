import { describe, expect, it } from "vitest";
import { formatCycleRangeText, latestGoalPerCategory, shouldCarryForwardToCycle } from "./cycles";
import type { PaySchedule } from "./payday-schedule";

// Learned paydays the carry-forward tests run against: the canonical 1st
// and 16th, and an edited 10th/25th.
const PAID_1_16: PaySchedule = { kind: "known", pattern: { first: 1, second: 16 }, corrected: false };
const PAID_10_25: PaySchedule = { kind: "known", pattern: { first: 10, second: 25 }, corrected: false };

// Mirrors pay-date.ts's own panamaMidnight anchor (Panama midnight = 05:00
// UTC, since Panama is UTC-5 year-round) -- shouldCarryForwardToCycle and
// formatCycleRangeText both read their Date inputs via panamaDateParts now
// (fix-list T5/T4), so a local `new Date(y, m, d)` input here would
// disagree with the real Panama-anchored value on any test machine outside
// UTC-5/no-DST, e.g. TZ=Asia/Tokyo landing a "local midnight" input on the
// previous UTC day.
function panama(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

describe("shouldCarryForwardToCycle", () => {
  // QUINCENAL regression safety -- reproduces exactly the old
  // quincenaForDay bucket-comparison behavior via the new date-range-
  // containment check (dueDayFallsWithinCycle).
  // PanaPass: fixed amount, Ongoing (no fixed date) -> must appear in every single cycle.
  it("PanaPass (Ongoing) carries into a cycle starting in the first quincena", () => {
    const rule = { hasFixedDate: false, dueDay: null };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 3), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  it("PanaPass (Ongoing) carries into a cycle starting in the second quincena too", () => {
    const rule = { hasFixedDate: false, dueDay: null };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 20), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  it("PanaPass (Ongoing) carries in regardless of dueDay being set", () => {
    // hasFixedDate alone decides when false -- dueDay is a Scheduled-only concept.
    const rule = { hasFixedDate: false, dueDay: 5 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 20), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  // Gym: fixed amount, Scheduled, due near month-end (dueDay 28) -> must show
  // up ONLY in the second quincena of each month, never the first.
  it("Gym (Scheduled, dueDay 28) does NOT carry into a cycle starting in the first quincena", () => {
    const rule = { hasFixedDate: true, dueDay: 28 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 3), "QUINCENAL", PAID_1_16)).toBe(false);
  });

  it("Gym (Scheduled, dueDay 28) DOES carry into a cycle starting in the second quincena", () => {
    const rule = { hasFixedDate: true, dueDay: 28 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 20), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  // Canonical periodStarts (1st/16th) here, not an arbitrary edited payday
  // like the 3rd/10th/20th used above -- the date-range-containment check
  // and the old day-of-month-bucket comparison only exactly agree when the
  // cycle boundary itself lands on the canonical 1st/16th anchor (see the
  // "an edited payday" test below for the case where they deliberately
  // diverge, and why the new behavior is the correct one).
  it("a Scheduled rule due on the 15th (boundary) carries only into the first quincena", () => {
    const rule = { hasFixedDate: true, dueDay: 15 };
    // September 2026: paid Tue Sep 1 and Wed Sep 16, so Sep 1-15 is one cycle.
    expect(shouldCarryForwardToCycle(rule, panama(2026, 9, 1), "QUINCENAL", PAID_1_16)).toBe(true);
    expect(shouldCarryForwardToCycle(rule, panama(2026, 9, 16), "QUINCENAL", PAID_1_16)).toBe(false);
  });

  it("a payday moved earlier moves the bill window with it", () => {
    // Aug 16, 2026 is a Sunday, so the 16th is paid Sat Aug 15: the cycle
    // from Aug 1 ends Aug 14, and a bill due the 15th falls in the next one.
    const rule = { hasFixedDate: true, dueDay: 15 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 1), "QUINCENAL", PAID_1_16)).toBe(false);
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 15), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  it("with no payday learned yet, holds bills through day 18 of the new cycle", () => {
    const rule = { hasFixedDate: true, dueDay: 18 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 1), "QUINCENAL", { kind: "none" })).toBe(true);
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 2), "QUINCENAL", { kind: "estimated" })).toBe(true);
    expect(shouldCarryForwardToCycle({ hasFixedDate: true, dueDay: 19 }, panama(2026, 8, 1), "QUINCENAL", { kind: "none" })).toBe(false);
  });

  it("a Scheduled rule due on the 16th carries only into the second quincena", () => {
    const rule = { hasFixedDate: true, dueDay: 16 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 1), "QUINCENAL", PAID_1_16)).toBe(false);
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 16), "QUINCENAL", PAID_1_16)).toBe(true);
  });

  it("a Scheduled rule with no dueDay set never carries forward (safe default)", () => {
    const rule = { hasFixedDate: true, dueDay: null };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 3), "QUINCENAL", PAID_1_16)).toBe(false);
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 20), "QUINCENAL", PAID_1_16)).toBe(false);
  });

  // The old day-of-month bucket comparison only ever looked at which
  // "half" periodStart's own day fell in -- it never checked whether the
  // cycle's REAL date range actually contains dueDay's occurrence. For an
  // edited/irregular payday (fully supported -- see EditPayInfoSheet) that
  // isn't the canonical 1st/16th, this could get it wrong: a cycle running
  // Aug10-Aug24 for a dueDay-16 expense genuinely covers that expense's due date,
  // and now correctly carries it forward, even though Aug10's own
  // day-of-month "bucket" (first half) used to disagree with dueDay 16's
  // bucket (second half).
  it("an edited (non-canonical) payday correctly carries in a dueDay its actual date range covers", () => {
    const rule = { hasFixedDate: true, dueDay: 16 };
    // Cycle range Aug10-Aug24 genuinely contains Aug16.
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 10), "QUINCENAL", PAID_10_25)).toBe(true);
  });

  // MONTHLY cadence -- a single cycle spans the whole month, so Ongoing
  // still carries into every cycle (once per cycle, by definition) and a
  // Scheduled rule now carries into every cycle too, regardless of
  // which day of the month its dueDay is -- the behavior that motivated
  // replacing the old two-bucket check with real date containment.
  it("MONTHLY cadence: PanaPass (Ongoing) still carries into a monthly cycle", () => {
    const rule = { hasFixedDate: false, dueDay: null };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 16), "MONTHLY", null)).toBe(true);
  });

  it("MONTHLY cadence: Gym (Scheduled, dueDay 28) carries into the one monthly cycle that contains it", () => {
    const rule = { hasFixedDate: true, dueDay: 28 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 16), "MONTHLY", null)).toBe(true);
  });

  it("MONTHLY cadence: a Scheduled rule due early in the month still carries in", () => {
    const rule = { hasFixedDate: true, dueDay: 3 };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 16), "MONTHLY", null)).toBe(true);
  });

  it("MONTHLY cadence: a Scheduled rule with no dueDay set still never carries forward", () => {
    const rule = { hasFixedDate: true, dueDay: null };
    expect(shouldCarryForwardToCycle(rule, panama(2026, 8, 16), "MONTHLY", null)).toBe(false);
  });
});

describe("latestGoalPerCategory", () => {
  it("keeps only the first (newest) goal per expenseCategoryId", () => {
    const goals = [
      { id: "g3", expenseCategoryId: "gym", targetAmount: 30 },
      { id: "g2", expenseCategoryId: "gym", targetAmount: 25 },
      { id: "g1", expenseCategoryId: "gym", targetAmount: 20 },
    ];
    const result = latestGoalPerCategory(goals);
    expect(result.size).toBe(1);
    expect(result.get("gym")).toEqual(goals[0]);
  });

  it("tracks each category independently", () => {
    const goals = [
      { id: "g1", expenseCategoryId: "gym", targetAmount: 30 },
      { id: "g2", expenseCategoryId: "panapass", targetAmount: 15 },
      { id: "g3", expenseCategoryId: "gym", targetAmount: 20 },
    ];
    const result = latestGoalPerCategory(goals);
    expect(result.size).toBe(2);
    expect(result.get("gym")).toEqual(goals[0]);
    expect(result.get("panapass")).toEqual(goals[1]);
  });

  it("returns an empty map for an empty list", () => {
    expect(latestGoalPerCategory([]).size).toBe(0);
  });
});

describe("formatCycleRangeText", () => {
  it("includes the year by default", () => {
    const cycle = { periodStart: panama(2026, 8, 1), periodEnd: panama(2026, 8, 15) };
    expect(formatCycleRangeText(cycle, {}, "QUINCENAL", null)).toBe("Aug 1–15, 2026");
  });

  it("omits the year when includeYear is false, same-month range", () => {
    const cycle = { periodStart: panama(2026, 8, 11), periodEnd: panama(2026, 8, 25) };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "QUINCENAL", null)).toBe("Aug 11–25");
  });

  it("omits the year when includeYear is false, a range spanning a month boundary", () => {
    const cycle = { periodStart: panama(2026, 7, 29), periodEnd: panama(2026, 8, 15) };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "QUINCENAL", null)).toBe("Jul 29 – Aug 15");
  });

  it("omits the year when includeYear is false, a same-day (zero-length) cycle", () => {
    const cycle = { periodStart: panama(2026, 8, 15), periodEnd: panama(2026, 8, 15) };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "QUINCENAL", null)).toBe("Aug 15");
  });

  it("ends an open cycle the day before its learned next payday", () => {
    const cycle = { periodStart: panama(2026, 9, 1), periodEnd: null };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "QUINCENAL", PAID_1_16)).toBe("Sep 1–15");
  });

  it("leaves an open cycle open-ended while no payday is known", () => {
    const cycle = { periodStart: panama(2026, 8, 1), periodEnd: null };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "QUINCENAL", { kind: "none" })).toBe("Aug 1 –");
    expect(formatCycleRangeText(cycle, {}, "QUINCENAL", { kind: "estimated" })).toBe("Aug 1, 2026 –");
  });

  it("a monthly open cycle still runs to the day before the same date next month", () => {
    const cycle = { periodStart: panama(2026, 8, 1), periodEnd: null };
    expect(formatCycleRangeText(cycle, { includeYear: false }, "MONTHLY", null)).toBe("Aug 1–31");
  });
});
