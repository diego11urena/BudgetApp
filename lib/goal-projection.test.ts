import { describe, expect, it } from "vitest";
import { computeGoalProjection } from "./goal-projection";
import { parseDateOnly } from "./pay-date";

describe("computeGoalProjection", () => {
  it("projects an ETA from the per-cycle contribution and remaining amount", () => {
    const result = computeGoalProjection({
      savedSoFar: 200,
      lifetimeTargetAmount: 1000,
      currentCycleRecurringAmount: 200,
      now: parseDateOnly("2026-08-02")!,
      frequency: "QUINCENAL",
      schedule: { kind: "known", pattern: { first: 2, second: 17 }, corrected: false },
    });
    // remaining 800, /200 per cycle = 4 quincenas. Walking 4 *real*
    // learned paydays forward from Aug 2, 2026 (Aug 17, Sep 2, Sep 17,
    // Oct 2) lands on Oct 2, not a flat 60-day (4*15) jump to Oct 1.
    expect(result.remaining).toBe(800);
    expect(result.percentage).toBe(20);
    expect(result.isComplete).toBe(false);
    expect(result.cyclesNeeded).toBe(4);
    expect(result.etaDate).toEqual(parseDateOnly("2026-10-02"));
  });

  it("rounds up partial quincenas", () => {
    const result = computeGoalProjection({
      savedSoFar: 0,
      lifetimeTargetAmount: 250,
      currentCycleRecurringAmount: 100,
      now: parseDateOnly("2026-08-02")!,
      frequency: "QUINCENAL",
      schedule: { kind: "estimated" },
    });
    // 250/100 = 2.5 -> 3 quincenas.
    expect(result.cyclesNeeded).toBe(3);
  });

  it("has no projection without a per-cycle contribution", () => {
    const result = computeGoalProjection({
      savedSoFar: 100,
      lifetimeTargetAmount: 1000,
      currentCycleRecurringAmount: null,
      frequency: "QUINCENAL",
      schedule: null,
    });
    expect(result.cyclesNeeded).toBeNull();
    expect(result.etaDate).toBeNull();
  });

  it("marks a goal complete once saved meets or exceeds the target, with no projection", () => {
    const result = computeGoalProjection({
      savedSoFar: 1200,
      lifetimeTargetAmount: 1000,
      currentCycleRecurringAmount: 100,
      frequency: "QUINCENAL",
      schedule: null,
    });
    expect(result.isComplete).toBe(true);
    expect(result.remaining).toBe(0);
    expect(result.percentage).toBe(100);
    expect(result.cyclesNeeded).toBeNull();
    expect(result.etaDate).toBeNull();
  });

  it("clamps display percentage at 100 even when overfunded", () => {
    const result = computeGoalProjection({
      savedSoFar: 1500,
      lifetimeTargetAmount: 1000,
      currentCycleRecurringAmount: null,
      frequency: "QUINCENAL",
      schedule: null,
    });
    expect(result.percentage).toBe(100);
  });

  it("without learned paydays, steps 15 days per cycle", () => {
    const result = computeGoalProjection({
      savedSoFar: 0,
      lifetimeTargetAmount: 400,
      currentCycleRecurringAmount: 100,
      now: parseDateOnly("2026-08-02")!,
      frequency: "QUINCENAL",
      schedule: { kind: "none" },
    });
    expect(result.etaDate).toEqual(parseDateOnly("2026-10-01"));
  });

  it("walks moved paydays (10/25 in early 2027)", () => {
    const result = computeGoalProjection({
      savedSoFar: 0,
      lifetimeTargetAmount: 300,
      currentCycleRecurringAmount: 100,
      now: parseDateOnly("2027-01-08")!,
      frequency: "QUINCENAL",
      schedule: { kind: "known", pattern: { first: 10, second: 25 }, corrected: false },
    });
    // Jan 8 is the moved Jan 10 payday: next are Jan 25, Feb 10, Feb 25.
    expect(result.etaDate).toEqual(parseDateOnly("2027-02-25"));
  });

  it("monthly budgets are unchanged: calendar months", () => {
    const result = computeGoalProjection({
      savedSoFar: 0,
      lifetimeTargetAmount: 200,
      currentCycleRecurringAmount: 100,
      now: parseDateOnly("2026-08-02")!,
      frequency: "MONTHLY",
      schedule: null,
    });
    expect(result.etaDate).toEqual(parseDateOnly("2026-10-02"));
  });
});
