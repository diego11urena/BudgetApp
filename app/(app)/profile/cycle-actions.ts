"use server";

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  carryForwardRecurringExpenses,
  formatCycleLabel,
  getActiveIncomeSource,
  latestGoalPerCategory,
  shouldCarryForwardToCycle,
  upsertCycleIncomeEntry,
} from "@/lib/cycles";
import { nowInPanama } from "@/lib/pay-date";
import { getPaySchedule } from "@/lib/pay-schedule";
import { revalidateAppPages } from "@/lib/revalidate";
import { withActionErrorHandling, type ActionResult } from "@/lib/action-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRequestLocale } from "@/lib/i18n/locale";
import { ignoreImportedMessages } from "@/lib/gmail-ignored";
import { getDictionary } from "@/lib/i18n/get-dictionary";

const ERASE_CYCLES_RATE_LIMIT = { max: 10, windowMs: 60_000 };

/**
 * Deletes every cycle for the user — cascades every transaction, budget
 * target, and income entry within them — then immediately creates a fresh
 * cycle with the current income baseline applied AND the most recent target
 * amount for every still-relevant recurring budget category carried
 * forward, mirroring what closeCycleAndStartNext does when closing a single
 * cycle. That logic reads the "previous cycle"'s targets — erasing removes
 * every cycle, so there's no previous cycle left afterward to read from,
 * which is why the recurring targets are captured *before* deleting.
 * Categories, the income source itself, and onboarding status are
 * untouched: this wipes history, not account setup. The whole thing runs in
 * one transaction so a failure partway through can't leave a fresh cycle
 * with no income entry.
 */
export const eraseAllCyclesAction = withActionErrorHandling(async function eraseAllCyclesAction(): Promise<
  ActionResult | undefined
> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const t = getDictionary(await getRequestLocale());

  // Deletes + fully recreates every cycle per call -- the most expensive
  // and destructive action in the app, worth throttling on its own.
  const rateLimit = await checkRateLimit(`erase-cycles:${userId}`, ERASE_CYCLES_RATE_LIMIT);
  if (!rateLimit.allowed) {
    return { error: t.common.tooManyAttempts(rateLimit.retryAfterSeconds) };
  }

  // Most recent target amount per recurring SAVINGS category, captured
  // before the delete below removes the cycles these targets live on.
  // EXPENSE categories don't need this capture step -- a RecurringExpense
  // already IS the current definition (not a historical snapshot), so
  // carryForwardRecurringExpenses below reads it directly post-delete.
  const recentGoals = await prisma.cycleBudgetGoal.findMany({
    where: { cycle: { userId }, expenseCategory: { recurring: true, type: "SAVINGS" } },
    include: { expenseCategory: true },
    orderBy: { createdAt: "desc" },
  });
  const latestGoalByCategory = latestGoalPerCategory(recentGoals);

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { budgetFrequency: true } });

    await ignoreImportedMessages(tx, userId, {});
    await tx.budgetCycle.deleteMany({ where: { userId } });

    const now = nowInPanama();
    const cycle = await tx.budgetCycle.create({
      data: { userId, label: formatCycleLabel(now), periodStart: now },
    });

    const incomeSource = await getActiveIncomeSource(tx, userId);
    if (incomeSource) {
      await upsertCycleIncomeEntry(tx, cycle.id, incomeSource.id, incomeSource.netPayAmount);
    }

    // Erase leaves no taps: a first cycle (with any Profile correction kept), or monthly.
    const schedule = await getPaySchedule(tx, userId);
    for (const goal of latestGoalByCategory.values()) {
      // Same rule closing a cycle normally applies: a MONTHLY category only
      // carries into the cycle(s) whose date range actually contains its dueDay.
      const rule = { hasFixedDate: goal.expenseCategory.frequency === "MONTHLY", dueDay: goal.expenseCategory.dueDay };
      if (!shouldCarryForwardToCycle(rule, now, user.budgetFrequency, schedule)) continue;
      await tx.cycleBudgetGoal.create({
        data: { cycleId: cycle.id, expenseCategoryId: goal.expenseCategoryId, targetAmount: goal.targetAmount },
      });
    }

    await carryForwardRecurringExpenses(tx, userId, cycle.id);
  });

  revalidateAppPages();
});

/**
 * Deletes one CLOSED cycle (cascading its transactions, targets and income
 * entries). The active cycle is refused -- deleting it would leave the user
 * with no open cycle; "Erase all cycles" is the way to reset that one.
 * Scoped by userId so a guessed cycleId can't touch someone else's data.
 */
export const deleteCycleAction = withActionErrorHandling(async function deleteCycleAction(
  cycleId: string,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const t = getDictionary(await getRequestLocale());

  const rateLimit = await checkRateLimit(`delete-cycle:${userId}`, ERASE_CYCLES_RATE_LIMIT);
  if (!rateLimit.allowed) {
    return { error: t.common.tooManyAttempts(rateLimit.retryAfterSeconds) };
  }

  const count = await prisma.$transaction(async (tx) => {
    await ignoreImportedMessages(tx, userId, { cycle: { id: cycleId, status: "CLOSED" } });
    return (await tx.budgetCycle.deleteMany({ where: { id: cycleId, userId, status: "CLOSED" } })).count;
  });
  if (count === 0) return { error: t.history.deleteCycle.notFound };

  revalidateAppPages();
});
