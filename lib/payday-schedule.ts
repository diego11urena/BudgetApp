import { panamaMidnight } from "./pay-date";
import { isPanamaHoliday } from "./panama-holidays";
import { computeCyclePace, monthEnd, type BudgetFrequency, type QuincenaPace } from "./quincena-pace";

// Panama is UTC-5 all year (no daylight saving), so day math on
// Panama-midnight dates is plain millisecond arithmetic -- far faster than
// lib/pay-date's Intl-based helpers, and learning does a lot of it.
const DAY_MS = 86_400_000;
const PANAMA_OFFSET_MS = 5 * 3_600_000;
function dayStart(date: Date): Date {
  return new Date(Math.floor((date.getTime() - PANAMA_OFFSET_MS) / DAY_MS) * DAY_MS + PANAMA_OFFSET_MS);
}
function shift(date: Date, days: number): Date {
  return new Date(dayStart(date).getTime() + days * DAY_MS);
}
function daysFrom(a: Date, b: Date): number {
  return Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / DAY_MS);
}
function ymd(date: Date): { year: number; month: number } {
  const x = new Date(date.getTime() - PANAMA_OFFSET_MS);
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1 };
}

/**
 * Paydays are never asked for: they're learned from the dates the user
 * tapped "I just got paid" (see lib/pay-schedule.ts for where those come
 * from). Pure -- no database -- so client components can use it too.
 */

/** Two paydays a month: `first` is 1-15; `second` is first + 15, or "last" (only with 15). */
export type PaydayPattern = { first: number; second: number | "last" };

/**
 * What's known about this user's paydays, quincena budgets only:
 * - none: no taps yet (first cycle) -- no countdown at all
 * - estimated: one tap, or taps that fit no pattern -- "about N days"
 * - known: learned (or corrected by the user) -- an exact next payday
 */
export type PaySchedule =
  | { kind: "none" }
  | { kind: "estimated" }
  | {
      kind: "known";
      pattern: PaydayPattern;
      corrected: boolean;
      /** Set while the open cycle is still the one signing up or "Erase all cycles" started (only possible with a correction). */
      firstCycle?: true;
    };

/** Tie-break order when two patterns fit equally well. */
export const PAYDAY_PATTERNS: readonly PaydayPattern[] = [
  { first: 15, second: 30 },
  { first: 10, second: 25 },
  { first: 15, second: "last" },
  { first: 1, second: 16 },
  ...Array.from({ length: 13 }, (_, i) => i + 2)
    .filter((n) => n !== 10)
    .map((n) => ({ first: n, second: n + 15 })),
];

const MAX_LATE_DAYS = 7;
const MAX_EARLY_DAYS = 3;
const LEARN_FROM_TAPS = 6;
const ESTIMATED_CYCLE_DAYS = 15;
/** Without a known payday, bills are held back through day 18 so none slip between cycles. */
const UNKNOWN_BILL_WINDOW_DAYS = 18;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The day a payday is really paid: the month's last day if `day` doesn't
 * exist (or is "last"), then one day earlier while it's a Sunday or a
 * Panama holiday. Saturday is a working day.
 */
export function actualPayday(year: number, month: number, day: number | "last"): Date {
  const last = daysInMonth(year, month);
  let date = panamaMidnight(year, month, day === "last" ? last : Math.min(day, last));
  while (date.getUTCDay() === 0 || isPanamaHoliday(date)) date = shift(date, -1);
  return date;
}

/** Every real payday of `pattern` within [from, to], in order. */
export function paydaysBetween(pattern: PaydayPattern, from: Date, to: Date): Date[] {
  const lo = dayStart(from).getTime();
  const hi = dayStart(to).getTime();
  // Start a month early: a payday can move back into the previous month (Jan 1 -> Dec 31).
  let { year, month } = ymd(from);
  month -= 1;
  if (month === 0) [year, month] = [year - 1, 12];
  const out: Date[] = [];
  while (panamaMidnight(year, month, 1).getTime() <= hi + 7 * 86_400_000) {
    for (const day of [pattern.first, pattern.second]) {
      const payday = actualPayday(year, month, day);
      if (payday.getTime() >= lo && payday.getTime() <= hi) out.push(payday);
    }
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** Days the tap came after the payday (negative = early), or null if outside the allowed window. */
function tapOffset(tap: Date, payday: Date): number | null {
  const offset = daysFrom(payday, tap);
  return offset >= -MAX_EARLY_DAYS && offset <= MAX_LATE_DAYS ? offset : null;
}

/** Growing penalty: late by n costs n², early by n costs 2n². */
function penalty(offset: number): number {
  return offset >= 0 ? offset * offset : 2 * offset * offset;
}

interface Fit {
  matched: number;
  exact: number;
  penalty: number;
}

/** Exact matches first, then more taps explained, then smaller penalties. */
function better(a: Fit, b: Fit): boolean {
  if (a.exact !== b.exact) return a.exact > b.exact;
  if (a.matched !== b.matched) return a.matched > b.matched;
  return a.penalty < b.penalty;
}

/**
 * Best one-to-one pairing of taps with paydays (each payday explains at
 * most one tap), keeping order -- so weekly taps can't all claim the same
 * payday. Small DP: at most 6 taps and a dozen paydays.
 */
function fitPattern(pattern: PaydayPattern, taps: Date[]): Fit {
  const paydays = paydaysBetween(pattern, shift(taps[0], -MAX_LATE_DAYS), shift(taps[taps.length - 1], MAX_EARLY_DAYS));
  const empty: Fit = { matched: 0, exact: 0, penalty: 0 };
  // best[i][j]: taps[0..i) against paydays[0..j)
  const best: Fit[][] = Array.from({ length: taps.length + 1 }, () => Array(paydays.length + 1).fill(empty));
  for (let i = 1; i <= taps.length; i++) {
    for (let j = 1; j <= paydays.length; j++) {
      let fit = better(best[i - 1][j], best[i][j - 1]) ? best[i - 1][j] : best[i][j - 1];
      const offset = tapOffset(taps[i - 1], paydays[j - 1]);
      if (offset !== null) {
        const prev = best[i - 1][j - 1];
        const paired = { matched: prev.matched + 1, exact: prev.exact + (offset === 0 ? 1 : 0), penalty: prev.penalty + penalty(offset) };
        if (better(paired, fit)) fit = paired;
      }
      best[i][j] = fit;
    }
  }
  return best[taps.length][paydays.length];
}

/**
 * The payday pattern that best explains the taps, or null if none fits:
 * every tap must match -- except one, once there are 5 or more -- so one
 * odd tap doesn't break a pattern, and at least half must land exactly on
 * a payday, so weekly, every-14-day or random taps don't drift into one.
 */
export function learnPattern(taps: Date[]): PaydayPattern | null {
  if (taps.length < 2) return null;
  const sorted = taps.map(dayStart).sort((a, b) => a.getTime() - b.getTime());
  let best: { pattern: PaydayPattern; fit: Fit } | null = null;
  for (const pattern of PAYDAY_PATTERNS) {
    const fit = fitPattern(pattern, sorted);
    const allowedMisses = sorted.length >= 5 ? 1 : 0;
    if (fit.matched < 2 || sorted.length - fit.matched > allowedMisses) continue;
    if (fit.exact * 2 < sorted.length) continue;
    if (!best || better(fit, best.fit)) best = { pattern, fit };
  }
  return best?.pattern ?? null;
}

/** `taps`: start dates of cycles begun with "I just got paid", any order; only the latest 6 count. */
export function resolvePaySchedule(taps: Date[], correction: PaydayPattern | null): PaySchedule {
  if (correction) {
    return taps.length === 0
      ? { kind: "known", pattern: correction, corrected: true, firstCycle: true }
      : { kind: "known", pattern: correction, corrected: true };
  }
  if (taps.length === 0) return { kind: "none" };
  const latest = [...taps].sort((a, b) => a.getTime() - b.getTime()).slice(-LEARN_FROM_TAPS);
  const pattern = learnPattern(latest);
  return pattern ? { kind: "known", pattern, corrected: false } : { kind: "estimated" };
}

/**
 * The payday after the one a cycle started on. A start up to 3 days before
 * a payday (or up to 7 after) counts as that payday being received -- but
 * a first cycle wasn't started by a payday, so only a payday already past
 * (or today) counts there.
 */
function nextPaydayAfter(pattern: PaydayPattern, start: Date, firstCycle: boolean): Date {
  const candidates = paydaysBetween(pattern, shift(start, -MAX_LATE_DAYS), shift(start, 50));
  let received: Date | null = null;
  for (const payday of candidates) {
    const offset = tapOffset(start, payday);
    if (firstCycle && offset !== null && offset < 0) continue;
    if (offset !== null && (received === null || penalty(offset) < penalty(daysFrom(received, start)))) {
      received = payday;
    }
  }
  const after = (received ?? start).getTime();
  return candidates.find((p) => p.getTime() > after)!;
}

export interface CycleTimeline {
  kind: "closed" | "monthly" | PaySchedule["kind"];
  start: Date;
  /**
   * Inclusive last day. Closed: the stored periodEnd. Known/estimated: the
   * day before the (expected) next payday. None: an internal 15-day guess
   * -- never shown as a date (see hasExactEnd).
   */
  end: Date;
  /** True when `end` is a real date the UI may show. */
  hasExactEnd: boolean;
  /** Expected next payday; null for a first cycle (none) and closed cycles. */
  nextPayday: Date | null;
  /** Days until nextPayday (0 once it's due); null when there's no countdown. */
  daysLeft: number | null;
  /** Today's day number within the cycle, from 1. */
  dayNumber: number;
  /** The cycle's length in days, or null when there's no exact payday -- then no length is ever shown. */
  totalDays: number | null;
  /** The day to show: dayNumber, capped at totalDays when there is one ("Day 17 of 17" once overdue). */
  shownDay: number;
  /** Unpaid bills due from start through this day (inclusive) are held back. */
  billWindowEnd: Date;
}

/**
 * The one place that decides a cycle's dates -- Home, bills, insights,
 * Breakdown, Activity, Summary, goal projections and goal carry-over all go
 * through it. `schedule` is required on purpose (null only for a monthly
 * budget, where it isn't used) so a caller can't silently skip it.
 * Closed cycles keep their stored dates; monthly budgets are unchanged.
 */
export function cycleTimeline(
  cycle: { periodStart: Date; periodEnd: Date | null },
  frequency: BudgetFrequency,
  schedule: PaySchedule | null,
  now: Date,
): CycleTimeline {
  const start = dayStart(cycle.periodStart);
  const today = dayStart(now);
  const dayNumber = Math.max(daysFrom(start, today) + 1, 1);

  if (cycle.periodEnd) {
    const end = dayStart(cycle.periodEnd);
    const billWindowEnd = end.getTime() > start.getTime() ? shift(end, -1) : start;
    const totalDays = daysFrom(start, end) + 1;
    return {
      kind: "closed",
      start,
      end,
      hasExactEnd: true,
      nextPayday: null,
      daysLeft: null,
      dayNumber,
      totalDays,
      shownDay: Math.min(dayNumber, totalDays),
      billWindowEnd,
    };
  }

  if (frequency === "MONTHLY") {
    const end = monthEnd(start);
    const daysLeft = Math.max(daysFrom(today, end) + 1, 0);
    const totalDays = daysFrom(start, end) + 1;
    return {
      kind: "monthly",
      start,
      end,
      hasExactEnd: true,
      nextPayday: shift(end, 1),
      daysLeft,
      dayNumber,
      totalDays,
      shownDay: Math.min(dayNumber, totalDays),
      billWindowEnd: end,
    };
  }

  const known = schedule ?? { kind: "estimated" as const };
  const nextPayday =
    known.kind === "known"
      ? nextPaydayAfter(known.pattern, start, known.firstCycle === true)
      : known.kind === "estimated"
        ? shift(start, ESTIMATED_CYCLE_DAYS)
        : null;
  const end = nextPayday ? shift(nextPayday, -1) : shift(start, ESTIMATED_CYCLE_DAYS - 1);
  const windowEnd = known.kind === "known" ? end : shift(start, UNKNOWN_BILL_WINDOW_DAYS - 1);
  const billWindowEnd = windowEnd.getTime() >= today.getTime() ? windowEnd : today;
  const daysLeft = nextPayday ? Math.max(daysFrom(today, nextPayday), 0) : null;
  const totalDays = known.kind === "known" ? daysFrom(start, end) + 1 : null;
  return {
    kind: known.kind,
    start,
    end,
    hasExactEnd: known.kind === "known",
    nextPayday,
    daysLeft,
    dayNumber,
    totalDays,
    shownDay: totalDays === null ? dayNumber : Math.min(dayNumber, totalDays),
    billWindowEnd,
  };
}

/** Pace over a timeline. Quincena budgets never show a negative daily amount; monthly is unchanged. */
export function cyclePace(timeline: CycleTimeline, input: { now: Date; amountLeft: number; totalExpenses: number }): QuincenaPace {
  const pace = computeCyclePace({ periodStart: timeline.start, periodEnd: timeline.end, ...input });
  return timeline.kind === "monthly" ? pace : { ...pace, perDay: Math.max(pace.perDay, 0) };
}

/** Whether a bill due on `dueDay` (clamped to short months) falls within [from, to]. */
export function dueDayInWindow(dueDay: number, from: Date, to: Date): boolean {
  const lo = dayStart(from).getTime();
  const hi = dayStart(to).getTime();
  let { year, month } = ymd(from);
  while (panamaMidnight(year, month, 1).getTime() <= hi) {
    const due = panamaMidnight(year, month, Math.min(dueDay, daysInMonth(year, month))).getTime();
    if (due >= lo && due <= hi) return true;
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
  return false;
}

/** The start of the cycle after the one `date` falls in -- for walking goal projections forward. */
export function nextCycleBoundary(date: Date, frequency: BudgetFrequency, schedule: PaySchedule | null): Date {
  if (frequency === "MONTHLY") return shift(monthEnd(date), 1);
  if (schedule?.kind === "known") {
    const day = dayStart(date).getTime();
    return paydaysBetween(schedule.pattern, date, shift(date, 50)).find((p) => p.getTime() > day)!;
  }
  return shift(date, ESTIMATED_CYCLE_DAYS);
}

/** Stored correction columns (31 = last day) -> pattern; null if unset or invalid. */
export function patternFromColumns(first: number | null, second: number | null): PaydayPattern | null {
  if (first === null || second === null) return null;
  const pattern: PaydayPattern = { first, second: second === 31 ? "last" : second };
  return PAYDAY_PATTERNS.some((p) => p.first === pattern.first && p.second === pattern.second) ? pattern : null;
}
