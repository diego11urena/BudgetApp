import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { TRANSACTION_SELECT } from "@/lib/cycle-financials";
import type { BudgetCycle, CycleIncomeEntry, IncomeFrequency, Prisma, PrismaClient } from "@/app/generated/prisma/client";
import {
  addDays,
  FIRST_CYCLE_BACKDATE_FLOOR_DAYS,
  formatCycleLabel,
  nowInPanama,
  panamaDateParts,
  parsePayDate,
} from "@/lib/pay-date";
import { isUniqueConstraintViolation } from "@/lib/prisma-errors";
import type { BudgetFrequency } from "@/lib/quincena-pace";
import { cycleTimeline, dueDayInWindow, type PaySchedule } from "@/lib/payday-schedule";
import { getPaySchedule } from "@/lib/pay-schedule";
import { formatFriendlyDate } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n/dictionary";

type Db = PrismaClient | Prisma.TransactionClient;

// Re-exported so every existing "@/lib/cycles" call site keeps working
// unchanged — these two now live in lib/pay-date.ts (a Prisma-free module)
// so ConfirmJustGotPaidSheet, a client component, can import them directly
// without pulling this file's server-only dependencies into the browser.
export { formatCycleLabel, parsePayDate };

/**
 * The user's own pay-cadence setting -- source of truth for every
 * cadence-aware cycle/carry-forward/pace calculation below. Wrapped in
 * cache() so app/layout.tsx (which resolves it for LocaleProvider's vocab)
 * and whichever page also needs it in the same request (dashboard, history,
 * transactions) share one Prisma round-trip instead of two -- same
 * per-request-dedupe pattern getOrCreateDraftCycle already uses, and
 * without getOrCreateDraftCycle's own staleness trap, since this value is
 * never mutated mid-request the way a cycle can be.
 */
export const getUserBudgetFrequency = cache(async (userId: string): Promise<BudgetFrequency> => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { budgetFrequency: true } });
  return user.budgetFrequency;
});

/**
 * How often the user is actually PAID, which is a separate question from
 * how they budget (see getUserBudgetFrequency above and the
 * payFrequency/budgetFrequency split on User). Together the two decide how
 * many paychecks a cycle expects -- see lib/paycheck-schedule.ts.
 */
export const getUserPayFrequency = cache(async (userId: string): Promise<IncomeFrequency> => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { payFrequency: true } });
  return user.payFrequency;
});

/**
 * Whether a recurring SAVINGS goal's most recent budget target should carry
 * forward into a newly-created cycle. No fixed date carries into every
 * cycle -- once per cycle, by definition. A fixed date carries into exactly
 * the cycle(s) whose date range actually contains an occurrence of dueDay
 * -- for a QUINCENAL cycle that's exactly one of the month's two cycles;
 * for a MONTHLY cycle (spanning the whole month) it's every cycle, since
 * any day 1-31 falls inside a one-month span.
 *
 * Goals only: they're still on ExpenseCategory's frequency enum, which each
 * caller normalizes to this hasFixedDate shape. RecurringExpense rows carry
 * into every cycle (carryForwardRecurringExpenses) and are split into
 * charged / not charged this cycle at read time instead.
 */
export function shouldCarryForwardToCycle(
  rule: { hasFixedDate: boolean; dueDay: number | null },
  newCyclePeriodStart: Date,
  budgetFrequency: BudgetFrequency,
  schedule: PaySchedule | null,
): boolean {
  if (!rule.hasFixedDate) return true;
  if (rule.dueDay === null) return false;
  // The new cycle's bill window, as of the day it starts (see lib/payday-schedule.ts).
  const timeline = cycleTimeline({ periodStart: newCyclePeriodStart, periodEnd: null }, budgetFrequency, schedule, newCyclePeriodStart);
  return dueDayInWindow(rule.dueDay, timeline.start, timeline.billWindowEnd);
}

/**
 * Given goals ordered newest-first (createdAt desc), keeps only the most
 * recent one per expenseCategoryId. Used when recreating recurring budget
 * targets on a brand-new cycle that has no single "previous cycle" to read
 * from (e.g. erasing all cycles) — pulled out as its own pure function so
 * the dedup-by-newest rule is unit-testable without a database.
 */
export function latestGoalPerCategory<T extends { expenseCategoryId: string }>(
  goalsNewestFirst: T[],
): Map<string, T> {
  const result = new Map<string, T>();
  for (const goal of goalsNewestFirst) {
    if (!result.has(goal.expenseCategoryId)) {
      result.set(goal.expenseCategoryId, goal);
    }
  }
  return result;
}

/**
 * Recomputes one category's CycleBudgetGoal for one cycle from its
 * CycleRecurringExpense children — the "maintained aggregate" every
 * existing category-level reader (dashboard's fixed-budget card, History,
 * Manage Categories' hasBudgetGoal check) keeps reading unchanged. Called
 * after any create/update/delete/carry-forward
 * touching a category's recurring expenses in a given cycle. Deletes the
 * CycleBudgetGoal row entirely when the sum is zero (no recurring expenses
 * left) rather than leaving a $0 row behind — hasBudgetGoal checks row
 * existence, not amount, so a stale zero row would wrongly keep marking an
 * emptied-out category as "used."
 */
export async function recomputeCategoryBudgetGoal(db: Db, cycleId: string, categoryId: string): Promise<void> {
  const aggregate = await db.cycleRecurringExpense.aggregate({
    where: { cycleId, recurringExpense: { categoryId } },
    _sum: { targetAmount: true },
  });
  const total = aggregate._sum.targetAmount;

  if (!total || total.isZero()) {
    await db.cycleBudgetGoal.deleteMany({ where: { cycleId, expenseCategoryId: categoryId } });
    return;
  }

  await db.cycleBudgetGoal.upsert({
    where: { cycleId_expenseCategoryId: { cycleId, expenseCategoryId: categoryId } },
    create: { cycleId, expenseCategoryId: categoryId, targetAmount: total },
    update: { targetAmount: total },
  });
}

/**
 * Snapshots every one of a user's recurring (recurring: true) RecurringExpense
 * rows into a newly-created cycle's CycleRecurringExpense rows, then
 * recomputes each affected category's CycleBudgetGoal aggregate. Marking
 * something recurring means it carries into EVERY cycle until deleted --
 * dueDay is only for display and due-soon nudges here, never a carry filter
 * (it used to be: a nominal half-month window around the due day, which
 * silently dropped bills whenever real cycles didn't line up with the
 * calendar halves, e.g. a cycle left open for a full month). Reused by
 * both closeCycleAndStartNext (normal "just got paid" flow) and
 * eraseAllCyclesAction — unlike the old CycleBudgetGoal-copying loop this
 * replaces, there's no "previous cycle's goals" to read: a RecurringExpense
 * already IS the current definition, not a historical snapshot, so both
 * call sites can query it directly by userId.
 */
export async function carryForwardRecurringExpenses(
  db: Db,
  userId: string,
  newCycleId: string,
): Promise<void> {
  const recurringExpenses = await db.recurringExpense.findMany({ where: { userId, recurring: true } });
  const affectedCategoryIds = new Set<string>();

  for (const recurringExpense of recurringExpenses) {
    // upsert, not create: makes this idempotent against a retry, so a
    // recurring expense can never end up with two snapshots for the same
    // new cycle.
    await db.cycleRecurringExpense.upsert({
      where: {
        cycleId_recurringExpenseId: { cycleId: newCycleId, recurringExpenseId: recurringExpense.id },
      },
      create: {
        cycleId: newCycleId,
        recurringExpenseId: recurringExpense.id,
        targetAmount: recurringExpense.amount,
      },
      update: {},
    });
    affectedCategoryIds.add(recurringExpense.categoryId);
  }

  for (const categoryId of affectedCategoryIds) {
    await recomputeCategoryBudgetGoal(db, newCycleId, categoryId);
  }
}

/**
 * Creates a RecurringExpense, its current-cycle CycleRecurringExpense
 * snapshot, and recomputes the category's aggregate -- the shared core of
 * "define a new recurring expense," used both by the explicit
 * "+ New recurring expense" flow (app/(app)/budget/recurring-actions.ts)
 * and by the transaction-level "This is a recurring expense" toggle's
 * no-existing-match branch (see linkOrCreateRecurringExpenseForTransaction
 * below).
 */
export async function createRecurringExpenseWithSnapshot(
  db: Db,
  params: {
    userId: string;
    categoryId: string;
    cycleId: string;
    name: string;
    amount: Prisma.Decimal | number | string;
    /** Day of the month it's charged; null/omitted for no set date. */
    dueDay?: number | null;
    /** Defaults true (the Prisma column's own default) -- false for a one-time expense that shouldn't carry into the next quincena. */
    recurring?: boolean;
  },
) {
  // RecurringExpense.categoryId has no DB-level type constraint -- every
  // caller today reaches this via getOrCreateCategory(..., "EXPENSE")
  // (itself type-scoped, so it can never hand back a SAVINGS category), but
  // nothing stops a future caller from passing an arbitrary id directly. If
  // one ever pointed at a SAVINGS category, recomputeCategoryBudgetGoal
  // would silently fold this expense's amount into that goal's aggregate
  // (and delete it once the sum hits zero) -- the SAVINGS/EXPENSE split
  // that the rest of the app assumes is airtight is really held together by
  // this convention alone. Fail loudly here instead of corrupting a goal's
  // number silently downstream.
  const category = await db.expenseCategory.findUniqueOrThrow({ where: { id: params.categoryId } });
  if (category.type !== "EXPENSE") {
    throw new Error(`createRecurringExpenseWithSnapshot: category ${params.categoryId} is ${category.type}, not EXPENSE`);
  }

  const recurringExpense = await db.recurringExpense.create({
    data: {
      userId: params.userId,
      categoryId: params.categoryId,
      name: params.name,
      amount: params.amount,
      dueDay: params.dueDay ?? null,
      recurring: params.recurring ?? true,
    },
  });

  await db.cycleRecurringExpense.create({
    data: { cycleId: params.cycleId, recurringExpenseId: recurringExpense.id, targetAmount: params.amount },
  });

  await recomputeCategoryBudgetGoal(db, params.cycleId, params.categoryId);

  return recurringExpense;
}

/**
 * The "This is a recurring expense" toggle's on-transition: an exact,
 * case-insensitive, trimmed name match within the transaction's own
 * category links to that existing RecurringExpense (creating this cycle's
 * snapshot first if one doesn't exist yet, using the recurring expense's
 * OWN amount as the target -- not this transaction's amount, which might
 * be a one-off variation); no match creates a brand-new one instead,
 * using this transaction's own name/category/amount and defaulting to
 * no set date (matching createRecurringExpenseWithSnapshot's own
 * default -- giving it a due day is a later,
 * explicit edit, not this same-moment action's job). Deliberately an exact
 * match, not the fuzzy
 * substring+10%-tolerance suggestion matcher used elsewhere -- this is a
 * same-moment user action, not a background suggestion, so a wrong
 * automatic link would be a real bug, not just an imperfect nudge.
 */
export async function linkOrCreateRecurringExpenseForTransaction(
  db: Db,
  params: {
    userId: string;
    transactionId: string;
    categoryId: string;
    cycleId: string;
    name: string;
    amount: Prisma.Decimal | number | string;
  },
): Promise<void> {
  const trimmedName = params.name.trim();
  const existing = await db.recurringExpense.findFirst({
    where: { categoryId: params.categoryId, name: { equals: trimmedName, mode: "insensitive" } },
  });

  if (existing) {
    await linkTransactionToRecurringExpense(db, {
      transactionId: params.transactionId,
      recurringExpenseId: existing.id,
      cycleId: params.cycleId,
    });
    return;
  }

  const created = await createRecurringExpenseWithSnapshot(db, {
    userId: params.userId,
    categoryId: params.categoryId,
    cycleId: params.cycleId,
    name: trimmedName,
    amount: params.amount,
  });

  await db.cycleTransaction.update({
    where: { id: params.transactionId },
    data: { recurringExpenseId: created.id },
  });
}

/**
 * The explicit "link this transaction to THAT recurring expense" primitive
 * -- an id, not a name lookup. Used by
 * linkOrCreateRecurringExpenseForTransaction's own existing-match branch
 * above, and directly by the transaction sheet's "Which recurring
 * expense?" picker (see RecurringExpensePicker.tsx) when the user picks a
 * specific existing one instead of typing a name to match against.
 * Ensures this cycle's own CycleRecurringExpense snapshot exists first --
 * one defined in an earlier cycle, or simply not carried into this one,
 * won't have one yet -- then points the transaction at it.
 *
 * Always adopts its own category onto the transaction. For the name-match
 * branch above the two already agree (the lookup is scoped to
 * params.categoryId), so this is a no-op there; for an explicit pick it's
 * the point -- the user directly choosing one IS them telling the app what
 * this transaction was for, a stronger signal than whatever category it
 * happened to be filed under (including no category at all, the common
 * case for a first-time Gmail import -- see findMatchSuggestion's own doc
 * comment on the same underlying gap).
 */
export async function linkTransactionToRecurringExpense(
  db: Db,
  params: { transactionId: string; recurringExpenseId: string; cycleId: string },
): Promise<void> {
  const recurringExpense = await db.recurringExpense.findUniqueOrThrow({
    where: { id: params.recurringExpenseId },
  });

  const hasSnapshot = await db.cycleRecurringExpense.findUnique({
    where: { cycleId_recurringExpenseId: { cycleId: params.cycleId, recurringExpenseId: params.recurringExpenseId } },
  });
  if (!hasSnapshot) {
    await db.cycleRecurringExpense.create({
      data: { cycleId: params.cycleId, recurringExpenseId: params.recurringExpenseId, targetAmount: recurringExpense.amount },
    });
    await recomputeCategoryBudgetGoal(db, params.cycleId, recurringExpense.categoryId);
  }

  await db.cycleTransaction.update({
    where: { id: params.transactionId },
    data: { recurringExpenseId: params.recurringExpenseId, expenseCategoryId: recurringExpense.categoryId },
  });
}

/**
 * The toggle's off-transition: unlinks one transaction without touching
 * the RecurringExpense definition itself -- other transactions, or past
 * cycles, may still reference it, so unlinking one payment must never
 * cascade into removing (or soft-deleting) it. Use the Recurring tab's
 * own Delete for that. Recomputing the aggregate here is a
 * defensive no-op in practice (targets live on CycleRecurringExpense, not
 * on which transactions happen to be linked) but costs nothing and keeps
 * this consistent with every other operation that touches a category's
 * recurring-expense state.
 */
export async function unlinkTransactionFromRecurringExpense(
  db: Db,
  params: { transactionId: string; cycleId: string; categoryId: string },
): Promise<void> {
  await db.cycleTransaction.update({
    where: { id: params.transactionId },
    data: { recurringExpenseId: null },
  });
  await recomputeCategoryBudgetGoal(db, params.cycleId, params.categoryId);
}

/** The user's active income source, if any — reused everywhere a cycle's income entry gets written. */
export function getActiveIncomeSource(db: Db, userId: string) {
  return db.incomeSource.findFirst({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Creates or updates a cycle's income entry for a given income source and
 * amount — the shared "make this cycle's income reflect this amount" step,
 * reused by closing a cycle, the post-close pay-amount prompt, editing
 * income settings, and erasing all cycles. Every call site today still
 * means "there's exactly one entry for this cycle/source pair, correct it
 * in place" (QUINCENAL's one-paycheck-per-cycle model) -- MONTHLY's
 * additive multi-paycheck logging goes through logPaycheckToOpenCycle
 * instead, a plain create, never this.
 *
 * No longer a true atomic upsert -- the unique index this used to rely on
 * (cycleId+incomeSourceId) was dropped so a cycle CAN hold more than one
 * entry (see the CycleIncomeEntry model's own schema comment). This does
 * an explicit find-then-write instead, which means it must be `await`ed
 * directly rather than pushed into a `$transaction([...])` array the way
 * every other query in that array is -- every call site either awaits
 * this inside an interactive `$transaction(async (tx) => ...)` callback,
 * or awaits it as its own statement before/after a separate transaction.
 * The residual race (two genuinely concurrent requests both finding "no
 * entry yet" for the same cycle) is narrow and already mitigated
 * client-side -- every relevant sheet disables its own submit while
 * pending -- and non-corrupting even if it happens (worst case: 2 entries
 * instead of 1, correctable via the per-entry edit/delete UI). Accepts
 * either the top-level Prisma client or an interactive $transaction's tx
 * client, since some callers need this to participate in a larger atomic
 * write.
 */
export async function upsertCycleIncomeEntry(
  db: Db,
  cycleId: string,
  incomeSourceId: string,
  netAmount: Prisma.Decimal | string | number,
) {
  const existing = await db.cycleIncomeEntry.findFirst({ where: { cycleId, incomeSourceId } });
  if (existing) {
    return db.cycleIncomeEntry.update({ where: { id: existing.id }, data: { netAmount } });
  }
  return db.cycleIncomeEntry.create({ data: { cycleId, incomeSourceId, netAmount } });
}

/**
 * Logs one paycheck into whichever cycle is currently open, ADDITIVELY --
 * a plain create, never touching any existing entry, so a MONTHLY-budget
 * cycle can accumulate 2+ paychecks (e.g. semi-monthly or biweekly pay)
 * into one month's total instead of the cycle resetting on every "I just
 * got paid" tap the way QUINCENAL's closeCycleAndStartNext does. Also
 * updates IncomeSource.netPayAmount as a UI prefill convenience (the
 * amount the next log-a-paycheck sheet defaults to) -- this was already
 * true of every other income-writing call site, and it's never read into
 * any real calculation (getCycleFinancials always sums the actual
 * CycleIncomeEntry rows), so "last amount logged wins" needs no special
 * handling even when paychecks vary in amount.
 *
 * QUINCENAL-budget accounts never call this -- their one-paycheck-per-
 * cycle model goes through closeCycleAndStartNext instead, same as today.
 */
export async function logPaycheckToOpenCycle(
  userId: string,
  amount: Prisma.Decimal | string | number,
  receivedAt: Date,
): Promise<CycleIncomeEntry> {
  const cycle = await getOrCreateDraftCycle(userId);

  return prisma.$transaction(async (tx) => {
    const incomeSource = await getActiveIncomeSource(tx, userId);
    if (!incomeSource) {
      throw new Error(`logPaycheckToOpenCycle: user ${userId} has no active income source`);
    }
    await tx.incomeSource.update({ where: { id: incomeSource.id }, data: { netPayAmount: amount } });
    return tx.cycleIncomeEntry.create({
      data: { cycleId: cycle.id, incomeSourceId: incomeSource.id, netAmount: amount, receivedAt },
    });
  });
}

/**
 * Corrects one already-logged paycheck's amount and/or date in place --
 * unlike a QUINCENAL cycle's pay-date edit (assessPayDateChange), this
 * never reassigns cycle membership or moves any transaction: a
 * CycleIncomeEntry's receivedAt is display metadata only, fixed to
 * whichever cycle it was logged into at creation time. MONTHLY-only in
 * practice (see MonthlyIncomeEntriesSheet) -- a QUINCENAL cycle's one
 * entry still goes through editCyclePayInfoAction/upsertCycleIncomeEntry.
 */
export function updateCycleIncomeEntry(
  db: Db,
  entryId: string,
  amount: Prisma.Decimal | string | number,
  receivedAt: Date,
) {
  return db.cycleIncomeEntry.update({ where: { id: entryId }, data: { netAmount: amount, receivedAt } });
}

/** Removes one logged paycheck entirely -- e.g. a duplicate log or a mistaken entry. See updateCycleIncomeEntry's own comment for why this needs no cross-cycle reassignment logic. */
export function deleteCycleIncomeEntry(db: Db, entryId: string) {
  return db.cycleIncomeEntry.delete({ where: { id: entryId } });
}

/** A cycle's individual logged paychecks, oldest first -- for MonthlyIncomeEntriesSheet's per-entry list (QUINCENAL's own single-entry UI never needs this; it just reads CycleFinancials.baseIncome). */
export function getCycleIncomeEntries(cycleId: string) {
  return prisma.cycleIncomeEntry.findMany({ where: { cycleId }, orderBy: { receivedAt: "asc" } });
}

/** Uncached read of the user's current open (DRAFT or ACTIVE) cycle -- see getOrCreateDraftCycle's own cache() trap warning for when this, not that, is the right call. */
export function findOpenCycle(userId: string) {
  return prisma.budgetCycle.findFirst({
    where: { userId, status: { in: ["DRAFT", "ACTIVE"] } },
    orderBy: { periodStart: "desc" },
  });
}

/**
 * Returns the user's current open (DRAFT or ACTIVE) cycle, creating one if
 * none exists yet. Onboarding writes progressively into this same cycle's
 * related rows. A cycle is a paycheck period, not a calendar month — it
 * stays open until explicitly closed via closeCycleAndStartNext, however
 * often that happens (e.g. twice a month for semi-monthly pay).
 *
 * The find-then-create below is not atomic on its own — two concurrent
 * calls (two tabs, a retried request) could both see no open cycle and
 * both try to create one. What actually prevents the duplicate is a
 * partial unique index on (userId) WHERE status IN (DRAFT, ACTIVE) — see
 * prisma/migrations/20260815035814_race_condition_partial_unique_indexes
 * — so the loser's create() throws P2002 instead of succeeding; catching
 * that and re-reading is what makes this function itself race-safe.
 *
 * Wrapped in cache() so layout.tsx, dashboard/page.tsx, and
 * transactions/page.tsx — which each call this once per request for the
 * same userId — share a single Prisma round-trip instead of three. That's
 * a per-request dedupe only, not a concurrency fix — it doesn't help two
 * different concurrent requests, which is why the DB constraint above is
 * still required.
 *
 * TRAP: cache() memoizes for the lifetime of the current request, keyed on
 * userId — so calling this again *later in the same request*, after
 * something in that same request closed or created a cycle (e.g. right
 * after closeCycleAndStartNext), returns the now-stale cached value, not
 * the actual current draft cycle. No caller does this today; if one ever
 * needs "the draft cycle, freshly re-read, after a mutation earlier in
 * this same request," call findOpenCycle directly instead of this.
 */
export const getOrCreateDraftCycle = cache(async (userId: string): Promise<BudgetCycle> => {
  const existing = await findOpenCycle(userId);
  if (existing) return existing;

  const now = nowInPanama();
  try {
    return await prisma.budgetCycle.create({
      data: { userId, label: formatCycleLabel(now), periodStart: now },
    });
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
    // Lost the race to a concurrent call that also passed the check above
    // — the unique index guarantees exactly one winner; re-read it.
    const winner = await findOpenCycle(userId);
    if (winner) return winner;
    throw error;
  }
});

/**
 * Which cycle actually covers a given date — the most recently-started
 * cycle whose periodStart is on or before it. Cycle membership has always
 * been a fixed cycleId set at creation time, never computed from a date
 * range, so this is only needed when a transaction's date is edited and
 * needs to move to whichever cycle its new (or already-mismatched) date
 * really belongs to (see updateTransactionAction). Null only if the date
 * predates every cycle the user has ever had.
 *
 * Closing twice in the same day is explicitly supported (see
 * closeCycleAndStartNext), which can leave two cycles with the *same*
 * periodStart day — periodStart desc alone doesn't break that tie
 * deterministically. createdAt asc as the tiebreaker resolves it to
 * whichever of the two existed first (the one that was open for most of
 * that day), rather than an arbitrary/unstable pick.
 *
 * A cycle that had already ended by the date is excluded -- otherwise a
 * zero-length closed cycle (closed the same instant it started) wins the
 * createdAt-asc tiebreak above against the real open cycle, and every
 * transaction from pay day on lands in the empty one. Adding into such a
 * cycle on purpose goes through findCycleForDatePreferring instead.
 */
export function findCycleForDate(userId: string, date: Date) {
  return prisma.budgetCycle.findFirst({
    where: {
      userId,
      periodStart: { lte: date },
      OR: [{ periodEnd: null }, { periodEnd: { gt: date } }],
    },
    orderBy: [{ periodStart: "desc" }, { createdAt: "asc" }],
  });
}

/**
 * findCycleForDate, except `preferredCycleId` wins whenever its own range
 * covers the date (end inclusive) -- for adding from a past cycle's own
 * History page, where the user explicitly picked that cycle (e.g. one
 * closed the same day it started, which findCycleForDate never returns).
 */
export async function findCycleForDatePreferring(userId: string, date: Date, preferredCycleId?: string) {
  if (preferredCycleId) {
    const preferred = await prisma.budgetCycle.findFirst({
      where: {
        id: preferredCycleId,
        userId,
        periodStart: { lte: date },
        OR: [{ periodEnd: null }, { periodEnd: { gte: date } }],
      },
    });
    if (preferred) return preferred;
  }
  return findCycleForDate(userId, date);
}

/**
 * The cycle immediately before and after a given one, by periodStart —
 * needed for past-cycle pay-date editing, to know the valid range a new
 * periodStart can move within without overlapping a neighbor. No such
 * lookup existed before this; cycle order was only ever walked forward
 * or resolved by date (findCycleForDate).
 */
export async function getAdjacentCycles(
  userId: string,
  cycle: Pick<BudgetCycle, "id" | "periodStart">,
): Promise<{ previous: BudgetCycle | null; next: BudgetCycle | null }> {
  const [previous, next] = await Promise.all([
    prisma.budgetCycle.findFirst({
      where: { userId, periodStart: { lt: cycle.periodStart }, id: { not: cycle.id } },
      orderBy: { periodStart: "desc" },
    }),
    prisma.budgetCycle.findFirst({
      where: { userId, periodStart: { gt: cycle.periodStart }, id: { not: cycle.id } },
      orderBy: { periodStart: "asc" },
    }),
  ]);
  return { previous, next };
}

/**
 * Like getAdjacentCycles but status-filtered to CLOSED only — for Breakdown's
 * prev/next navigation, so "next" never lands on the open draft cycle.
 */
export async function getAdjacentClosedCycles(
  userId: string,
  cycle: Pick<BudgetCycle, "id" | "periodStart">,
): Promise<{ previous: BudgetCycle | null; next: BudgetCycle | null }> {
  const [previous, next] = await Promise.all([
    prisma.budgetCycle.findFirst({
      where: {
        userId,
        status: "CLOSED",
        periodStart: { lt: cycle.periodStart },
        id: { not: cycle.id },
      },
      orderBy: { periodStart: "desc" },
    }),
    prisma.budgetCycle.findFirst({
      where: {
        userId,
        status: "CLOSED",
        periodStart: { gt: cycle.periodStart },
        id: { not: cycle.id },
      },
      orderBy: { periodStart: "asc" },
    }),
  ]);
  return { previous, next };
}

/**
 * Moves `fromCycleId`'s transactions dated within `occurredAt` to
 * `toCycleId` -- shared by the pay-date edit and a late "I just got paid",
 * so both keep every transaction in the cycle its date belongs to (see
 * findCycleForDate). A moved bill payment keeps counting as paid: the
 * target cycle gets the bill if it doesn't have it yet, and a one-time bill
 * with no payment left behind leaves the source cycle along with it.
 * Returns how many transactions moved.
 */
export async function moveTransactionsBetweenCycles(
  db: Db,
  params: { fromCycleId: string; toCycleId: string; occurredAt: { gte: Date; lt?: Date } },
): Promise<number> {
  const { fromCycleId, toCycleId, occurredAt } = params;
  const linked = await db.cycleTransaction.findMany({
    where: { cycleId: fromCycleId, occurredAt, recurringExpenseId: { not: null } },
    select: { recurringExpense: true },
    distinct: ["recurringExpenseId"],
  });
  const { count } = await db.cycleTransaction.updateMany({
    where: { cycleId: fromCycleId, occurredAt },
    data: { cycleId: toCycleId },
  });

  for (const { recurringExpense: bill } of linked) {
    if (!bill) continue;
    const sourceSnapshot = await db.cycleRecurringExpense.findUnique({
      where: { cycleId_recurringExpenseId: { cycleId: fromCycleId, recurringExpenseId: bill.id } },
    });
    await db.cycleRecurringExpense.upsert({
      where: { cycleId_recurringExpenseId: { cycleId: toCycleId, recurringExpenseId: bill.id } },
      create: { cycleId: toCycleId, recurringExpenseId: bill.id, targetAmount: sourceSnapshot?.targetAmount ?? bill.amount },
      update: {},
    });
    if (!bill.recurring && sourceSnapshot) {
      const paymentsLeft = await db.cycleTransaction.count({ where: { cycleId: fromCycleId, recurringExpenseId: bill.id } });
      if (paymentsLeft === 0) await db.cycleRecurringExpense.delete({ where: { id: sourceSnapshot.id } });
    }
    await recomputeCategoryBudgetGoal(db, toCycleId, bill.categoryId);
    await recomputeCategoryBudgetGoal(db, fromCycleId, bill.categoryId);
  }
  return count;
}

/**
 * How many transactions "I just got paid" with this pay date would move
 * into the new cycle -- shown before the user confirms. Same clamp and
 * range closeCycleAndStartNext uses, so the two can't disagree.
 */
export function countTransactionsMovingOnClose(
  cycle: Pick<BudgetCycle, "id" | "periodStart">,
  payDate: Date,
): Promise<number> {
  return prisma.cycleTransaction.count({
    where: { cycleId: cycle.id, occurredAt: { gte: closePayDate(cycle, payDate) } },
  });
}

/** A pay date before the cycle began would end it before its start -- clamp to the start. */
function closePayDate(cycle: Pick<BudgetCycle, "periodStart">, payDate: Date): Date {
  return payDate.getTime() < cycle.periodStart.getTime() ? cycle.periodStart : payDate;
}

export interface PayDateChangeAssessment {
  ok: true;
  /** False when the candidate date is identical to the cycle's current periodStart — a net-pay-only edit, nothing to reassign. */
  changed: boolean;
  movingCount: number;
  direction: "in" | "out" | null;
  otherCycleId: string | null;
  otherCycleLabel: string | null;
  /** The exact occurredAt range the commit path's updateMany must reuse verbatim — computed once here so preview and commit can never disagree. */
  moveRange: { gte: Date; lt: Date } | null;
}

export type PayDateChangeResult = PayDateChangeAssessment | { ok: false; error: string };

/**
 * What would happen if a cycle's periodStart moved to newPeriodStart —
 * shared by the pay-date preview action and the actual commit, so the
 * count a user is shown before confirming is guaranteed to match what
 * really gets reassigned. Moving periodStart only ever affects the
 * boundary with the PREVIOUS cycle (the boundary with the next cycle is
 * that next cycle's own periodStart, untouched by this edit) — earlier
 * pulls transactions in from the previous cycle, later pushes this
 * cycle's earliest transactions back to it. Rejects outright (no
 * cascading multi-cycle reassignment) if the candidate date would
 * overlap either neighbor.
 */
export async function assessPayDateChange(
  userId: string,
  cycle: Pick<BudgetCycle, "id" | "periodStart">,
  newPeriodStart: Date,
  t: Dictionary["dashboard"]["editPayInfo"],
): Promise<PayDateChangeResult> {
  const { previous, next } = await getAdjacentCycles(userId, cycle);

  if (previous && newPeriodStart.getTime() <= previous.periodStart.getTime()) {
    return {
      ok: false,
      error: next
        ? t.payDateAfterAndBefore(formatFriendlyDate(previous.periodStart), formatFriendlyDate(next.periodStart))
        : t.payDateAfter(formatFriendlyDate(previous.periodStart)),
    };
  }
  if (next && newPeriodStart.getTime() >= next.periodStart.getTime()) {
    return {
      ok: false,
      error: t.payDateAfterAndBefore(
        previous ? formatFriendlyDate(previous.periodStart) : t.startOfHistory,
        formatFriendlyDate(next.periodStart),
      ),
    };
  }

  const oldStart = cycle.periodStart;
  if (newPeriodStart.getTime() === oldStart.getTime()) {
    return {
      ok: true,
      changed: false,
      movingCount: 0,
      direction: null,
      otherCycleId: null,
      otherCycleLabel: null,
      moveRange: null,
    };
  }

  if (!previous) {
    // The account's very first cycle has no previous neighbor to bound it
    // below, so an accidental backdate (a fat-fingered year, say) would
    // otherwise go through unchecked. Generous on purpose -- a legitimate
    // correction is realistically at most a few weeks off, never years --
    // and only applies to an actual change, never to re-saving whatever
    // value is already stored (see the unchanged-value return above).
    const earliestAllowed = addDays(nowInPanama(), -FIRST_CYCLE_BACKDATE_FLOOR_DAYS);
    if (newPeriodStart.getTime() < earliestAllowed.getTime()) {
      return {
        ok: false,
        error: `Pay date can't be more than ${FIRST_CYCLE_BACKDATE_FLOOR_DAYS} days in the past for your first quincena.`,
      };
    }
    // Nothing before this cycle to pull from or push into.
    return {
      ok: true,
      changed: true,
      movingCount: 0,
      direction: null,
      otherCycleId: null,
      otherCycleLabel: null,
      moveRange: null,
    };
  }

  const direction: "in" | "out" = newPeriodStart.getTime() < oldStart.getTime() ? "in" : "out";
  const moveRange =
    direction === "in" ? { gte: newPeriodStart, lt: oldStart } : { gte: oldStart, lt: newPeriodStart };
  const movingCount = await prisma.cycleTransaction.count({
    where: { cycleId: direction === "in" ? previous.id : cycle.id, occurredAt: moveRange },
  });

  return {
    ok: true,
    changed: true,
    movingCount,
    direction,
    otherCycleId: previous.id,
    otherCycleLabel: previous.label,
    moveRange,
  };
}

/**
 * "Aug 1–15, 2026" (same month) or "Jul 29 – Aug 15, 2026" (spanning a
 * month boundary) — for confirmation-message copy naming a cycle's actual
 * date range. Uses the real stored periodEnd for a closed cycle (set at
 * close time to whatever the next cycle's periodStart was) rather than
 * a calendar guess; an open cycle gets its end from cycleTimeline
 * (lib/payday-schedule.ts), or is open-ended ("Aug 1 –") when the
 * payday isn't known yet.
 *
 * `includeYear: false` (e.g. a page header naming the current, obviously-
 * this-year cycle — "Aug 11–25" rather than "Aug 11–25, 2026") drops the
 * year from every branch; defaults to true so existing callers (older
 * confirmation-copy contexts, where the year is genuinely useful context)
 * are unaffected.
 *
 * Every day/month/year read here goes through panamaDateParts, and every
 * toLocaleDateString call gets an explicit America/Panama timeZone --
 * `.toDateString()`/`.getMonth()`/`.getDate()`/`.getFullYear()` and a
 * timeZone-less toLocaleDateString all read the *calling machine's* local
 * timezone, which only agreed with Panama's calendar day because this app
 * has only ever run from Vercel's UTC servers or a Panama-timezone dev
 * machine.
 */
export function formatCycleRangeText(
  cycle: Pick<BudgetCycle, "periodStart" | "periodEnd">,
  options: { includeYear?: boolean },
  budgetFrequency: BudgetFrequency,
  // Only matters for a still-open cycle: with no known payday yet its end
  // isn't a real date, so it reads open-ended ("Jan 8 –").
  schedule: PaySchedule | null,
): string {
  const { includeYear = true } = options;
  const timeline = cycleTimeline(cycle, budgetFrequency, schedule, cycle.periodStart);
  if (!timeline.hasExactEnd) {
    return `${cycle.periodStart.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(includeYear ? { year: "numeric" } : {}),
      timeZone: "America/Panama",
    })} –`;
  }
  const end = timeline.end;
  const startParts = panamaDateParts(cycle.periodStart);
  const endParts = panamaDateParts(end);
  const dateOpts: Intl.DateTimeFormatOptions = includeYear
    ? { month: "short", day: "numeric", year: "numeric", timeZone: "America/Panama" }
    : { month: "short", day: "numeric", timeZone: "America/Panama" };
  // A same-day close (closing twice in one day is explicitly supported —
  // see closeCycleAndStartNext) makes periodStart and periodEnd the same
  // calendar day; "Aug 15–15, 2026" would read as a typo, not a range.
  if (startParts.year === endParts.year && startParts.month === endParts.month && startParts.day === endParts.day) {
    return includeYear ? formatFriendlyDate(cycle.periodStart) : cycle.periodStart.toLocaleDateString("en-US", dateOpts);
  }
  const sameMonth = startParts.year === endParts.year && startParts.month === endParts.month;
  const startText = cycle.periodStart.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/Panama",
  });
  if (sameMonth) {
    return includeYear ? `${startText}–${endParts.day}, ${endParts.year}` : `${startText}–${endParts.day}`;
  }
  return includeYear
    ? `${startText} – ${formatFriendlyDate(end)}`
    : `${startText} – ${end.toLocaleDateString("en-US", dateOpts)}`;
}

/** The user's most recent cycles, newest first. Retains all history — never deletes. */
export function getRecentCycles(userId: string, limit = 5) {
  return prisma.budgetCycle.findMany({
    where: { userId },
    orderBy: { periodStart: "desc" },
    take: limit,
    include: {
      incomeEntries: { select: { netAmount: true } },
      // TRANSACTION_SELECT -- an explicit select instead of `include: true`
      // so this, the largest payload on the dashboard's hot path, doesn't
      // drag every other transaction/category column (or, previously, an
      // entirely unused budgetGoals relation) along for the ride; see its
      // own doc comment for why these exact fields.
      transactions: { select: TRANSACTION_SELECT },
    },
  });
}

/**
 * Every closed cycle for the user, newest first — for the dedicated
 * History list (Profile -> History), as opposed to getRecentCycles'
 * smaller preview which also includes the still-open current cycle.
 * Filters status in the query itself rather than after fetching.
 */
export function getClosedCycles(userId: string, limit = 20) {
  return prisma.budgetCycle.findMany({
    where: { userId, status: "CLOSED" },
    orderBy: { periodStart: "desc" },
    take: limit,
    include: {
      incomeEntries: { select: { netAmount: true } },
      transactions: { select: TRANSACTION_SELECT },
    },
  });
}

export interface CloseCycleResult {
  closedCycle: BudgetCycle;
  newCycle: BudgetCycle;
  /** Transactions dated on or after the pay date, moved into the new cycle. */
  movedCount: number;
}

/**
 * "Just got paid" (QUINCENAL) / "Close this month" (MONTHLY): closes the
 * current open cycle and starts the next one, carrying forward the
 * recurring setup (fixed-expense and savings targets, and -- only when
 * carryIncomeForward is true -- income) so the user never has to redo
 * onboarding-style setup for a new cycle. Logged transactions stay with
 * the closed cycle -- except any dated on or after the pay date (a late
 * tap with the real, earlier date picked), which belong to the new cycle
 * and move there (moveTransactionsBetweenCycles).
 *
 * payDate anchors the new cycle's periodStart (and the old cycle's
 * periodEnd) — defaults to now, but the caller can pass an actual past pay
 * date (see ConfirmJustGotPaidSheet) for when the user opens the app a day
 * or two after actually getting paid, so days-remaining/daily-pace math
 * (lib/quincena-pace.ts) anchors to the real payday, not to whenever they
 * happened to tap the button.
 */
export async function closeCycleAndStartNext(
  userId: string,
  payDate: Date = nowInPanama(),
  options: {
    /**
     * Whether the new cycle's income should be seeded from the active
     * IncomeSource's own netPayAmount -- true (the default) preserves
     * today's QUINCENAL behavior exactly: one paycheck per cycle, so
     * "next cycle = same paycheck as last time" is the right assumption.
     * MONTHLY's "Close this month" rollover passes false: seeding from
     * the last logged paycheck amount would double-count once the
     * user's real paychecks for the new month get logged individually
     * via logPaycheckToOpenCycle -- a new MONTHLY cycle should start at
     * $0 income, not a guess.
     */
    carryIncomeForward?: boolean;
  } = {},
): Promise<CloseCycleResult> {
  const { carryIncomeForward = true } = options;
  const currentCycle = await getOrCreateDraftCycle(userId);
  // A pay date before this cycle began would give it an end before its
  // start and overlap the previous cycle -- the close sheet's min already
  // prevents it, this is the backstop (a tampered request, or a same-day
  // close where periodStart carries a time of day past the midnight payDate).
  payDate = closePayDate(currentCycle, payDate);

  let closedCycle: BudgetCycle;
  let newCycle: BudgetCycle;
  let movedCount = 0;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Read once, up front, so the savings-goal carry-forward loop below
      // and carryForwardRecurringExpenses agree on the same cadence for
      // this one close -- a mid-transaction cadence change isn't a real
      // scenario, but reading it twice would leave that possibility open.
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { budgetFrequency: true } });

      const closed = await tx.budgetCycle.update({
        where: { id: currentCycle.id },
        data: { status: "CLOSED", periodEnd: payDate },
      });

      const created = await tx.budgetCycle.create({
        data: {
          userId,
          label: formatCycleLabel(payDate),
          periodStart: payDate,
          status: "ACTIVE",
        },
      });

      if (carryIncomeForward) {
        const incomeSource = await getActiveIncomeSource(tx, userId);
        if (incomeSource) {
          await upsertCycleIncomeEntry(tx, created.id, incomeSource.id, incomeSource.netPayAmount);
        }
      }

      // Only categories marked recurring auto-carry their most recent target
      // into the new cycle — a category's own setting, independent of any
      // one cycle's targetAmount (which is never rewritten by this). Which
      // *cycles* a category carries into is a separate decision (see
      // shouldCarryForwardToCycle): BIWEEKLY carries into all of them, MONTHLY
      // only into the one quincena matching its dueDay. SAVINGS categories
      // still work exactly this way today (the Goals tab has no concept of
      // individual recurring expenses). EXPENSE categories moved to the
      // RecurringExpense model -- see carryForwardRecurringExpenses.
      // Read after the new cycle exists, so this close's own pay date counts.
      const schedule = await getPaySchedule(tx, userId);
      const previousSavingsGoals = await tx.cycleBudgetGoal.findMany({
        where: { cycleId: closed.id, expenseCategory: { recurring: true, type: "SAVINGS" } },
        include: { expenseCategory: true },
      });

      for (const goal of previousSavingsGoals) {
        const rule = { hasFixedDate: goal.expenseCategory.frequency === "MONTHLY", dueDay: goal.expenseCategory.dueDay };
        if (!shouldCarryForwardToCycle(rule, created.periodStart, user.budgetFrequency, schedule)) continue;

        // upsert, not create: makes this idempotent against a retry of this
        // transaction, so a rule can never end up with two CycleBudgetGoal
        // rows for the same new cycle.
        await tx.cycleBudgetGoal.upsert({
          where: {
            cycleId_expenseCategoryId: { cycleId: created.id, expenseCategoryId: goal.expenseCategoryId },
          },
          create: {
            cycleId: created.id,
            expenseCategoryId: goal.expenseCategoryId,
            targetAmount: goal.targetAmount,
          },
          update: {},
        });
      }

      await carryForwardRecurringExpenses(tx, userId, created.id);

      const moved = await moveTransactionsBetweenCycles(tx, {
        fromCycleId: closed.id,
        toCycleId: created.id,
        occurredAt: { gte: payDate },
      });

      return { closed, created, moved };
    });
    closedCycle = result.closed;
    newCycle = result.created;
    movedCount = result.moved;
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
    // Lost the race to a concurrent "I just got paid" on the same draft
    // cycle (two tabs, near-simultaneous taps) — the partial unique index
    // on (userId) WHERE status IN (DRAFT, ACTIVE) means only one of the two
    // budgetCycle.create calls above can win, and the loser's whole
    // transaction rolls back (including its own close of currentCycle),
    // never leaving partial state. The cycle IS closed regardless — just by
    // the other caller — so re-read what actually happened instead of
    // surfacing this as a failure.
    const [reReadClosed, reReadNew] = await Promise.all([
      prisma.budgetCycle.findUniqueOrThrow({ where: { id: currentCycle.id } }),
      findOpenCycle(userId),
    ]);
    if (!reReadNew) throw error;
    closedCycle = reReadClosed;
    newCycle = reReadNew;
  }

  return { closedCycle, newCycle, movedCount };
}
