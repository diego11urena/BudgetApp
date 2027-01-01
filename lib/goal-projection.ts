import type { BudgetFrequency } from "./quincena-pace";
import { nextCycleBoundary, type PaySchedule } from "./payday-schedule";
import { nowInPanama } from "./pay-date";

export interface GoalProjection {
  /** Amount left to save, clamped to 0. */
  remaining: number;
  /** Saved-so-far / target, clamped to [0, 100] for a ring/bar; the raw value can exceed 100. */
  percentage: number;
  isComplete: boolean;
  /** Cycles needed at the current per-cycle contribution — null if there's no contribution to project from. */
  cyclesNeeded: number | null;
  /** Projected completion date at the current per-cycle contribution — null if it can't be projected. */
  etaDate: Date | null;
}

/**
 * Projects when a goal will be reached from its per-cycle contribution
 * (the planned CycleBudgetGoal target, not the actual amount logged this
 * cycle) and what's left to save — matches how the UI states it: "Per-cycle
 * contribution: $X -> on track to hit goal by [date]".
 */
export function computeGoalProjection(input: {
  savedSoFar: number;
  lifetimeTargetAmount: number;
  currentCycleRecurringAmount: number | null;
  now?: Date;
  frequency: BudgetFrequency;
  /** Learned paydays (lib/pay-schedule.ts); null for a monthly budget. */
  schedule: PaySchedule | null;
}): GoalProjection {
  const { savedSoFar, lifetimeTargetAmount, currentCycleRecurringAmount, frequency, schedule } = input;
  const now = input.now ?? nowInPanama();

  const remaining = Math.max(lifetimeTargetAmount - savedSoFar, 0);
  const percentage =
    lifetimeTargetAmount > 0 ? Math.min((savedSoFar / lifetimeTargetAmount) * 100, 100) : 0;
  const isComplete = remaining <= 0;

  if (isComplete || !currentCycleRecurringAmount || currentCycleRecurringAmount <= 0) {
    return { remaining, percentage, isComplete, cyclesNeeded: null, etaDate: null };
  }

  const cyclesNeeded = Math.ceil(remaining / currentCycleRecurringAmount);
  // Walks forward through cyclesNeeded real cycles: the learned paydays
  // when known, else 15 days at a time (a monthly budget: calendar months).
  let etaDate = new Date(now);
  for (let i = 0; i < cyclesNeeded; i++) {
    etaDate = nextCycleBoundary(etaDate, frequency, schedule);
  }

  return { remaining, percentage, isComplete, cyclesNeeded, etaDate };
}
