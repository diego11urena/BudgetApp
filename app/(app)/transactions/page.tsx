import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { PieChart } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/app/generated/prisma/client";
import { formatCycleRangeText, getOrCreateDraftCycle, getUserBudgetFrequency } from "@/lib/cycles";
import { getUserPaySchedule } from "@/lib/pay-schedule";
import type { CycleTransactionSummary } from "@/lib/cycle-financials";
import { toCycleTransactionSummary, TRANSACTION_SELECT } from "@/lib/cycle-financials";
import { formatCurrency } from "@/lib/format";
import { getOrderedCategoryNames } from "@/lib/category-order";
import { getRecurringExpenseOptions } from "@/lib/recurring-expenses";
import { formatCycleLabel } from "@/lib/pay-date";
import { TRANSACTION_TYPES } from "@/lib/transaction-type";
import { TransactionList } from "../_components/TransactionList";
import { TransactionFilters } from "./_components/TransactionFilters";
import { getRequestLocale } from "@/lib/i18n/locale";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { parsePrompt } from "@/lib/insight-prompts";
import { InsightPromptHost } from "../_components/insights/InsightPromptHost";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDictionary(await getRequestLocale());
  return { title: t.transactions.metaTitle };
}

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    type?: string;
    category?: string;
    /** Set by TransactionFilters' own quincena selector when viewing a past cycle -- absent means "the current cycle" (see cycle.id fallback below), not "every cycle ever." */
    cycleId?: string;
    /** An insight's follow-up prompt (see lib/insight-prompts.ts); a duplicate prompt also narrows the list to its two charges. */
    prompt?: string;
    insight?: string;
    ids?: string;
  }>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const t = getDictionary(await getRequestLocale());

  const cycle = await getOrCreateDraftCycle(userId);
  const params = await searchParams;
  const { q, type, category, cycleId } = params;
  const prompt = parsePrompt(params);
  // A duplicate prompt narrows the list to its two charges; a single-charge
  // prompt keeps the list (filtered by its own link) and marks the charge.
  const pairIds = prompt?.kind === "duplicate" ? prompt.ids : undefined;
  const highlightIds =
    pairIds ?? (prompt?.kind === "large" || prompt?.kind === "new-recurring" ? [prompt.target] : undefined);

  const where: Prisma.CycleTransactionWhereInput = pairIds ? { cycle: { userId }, id: { in: pairIds } } : {
    // cycleId alone would be enough to scope correctly (a transaction's
    // cycle either belongs to this user or it doesn't), but keeping
    // cycle: { userId } unconditionally here too means a tampered/foreign
    // cycleId in the URL just matches zero rows rather than needing its
    // own separate ownership check.
    cycle: { userId },
    // Defaults to the current cycle, not "every cycle" -- with no filter
    // here, this page used to silently return the user's entire
    // transaction history (cut off at take: 100 below with no on-screen
    // indicator), the most abrupt scope jump in the app relative to every
    // other screen, which is cycle-scoped by default.
    cycleId: cycleId ?? cycle.id,
    ...(TRANSACTION_TYPES.includes(type as (typeof TRANSACTION_TYPES)[number])
      ? { type: type as (typeof TRANSACTION_TYPES)[number] }
      : {}),
    ...(category === "uncategorized"
      ? { expenseCategoryId: null }
      : category
        ? { expenseCategoryId: category }
        : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { expenseCategory: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [
    rawTransactions,
    expenseCategoryNames,
    savingsCategoryNames,
    incomeCategoryNames,
    recurringOptions,
    allCategories,
    recentCycles,
    budgetFrequency,
  ] = await Promise.all([
      prisma.cycleTransaction.findMany({
        where,
        orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
        take: 100,
        // TRANSACTION_SELECT covers everything toCycleTransactionSummary
        // reads off the row itself; this page also names the cycle it
        // belongs to (a transaction can span cycles via the selector), so
        // only label/status are added on top -- not every BudgetCycle column.
        select: { ...TRANSACTION_SELECT, cycle: { select: { label: true, status: true } } },
      }),
      getOrderedCategoryNames(userId, cycle.id, "EXPENSE"),
      getOrderedCategoryNames(userId, cycle.id, "SAVINGS"),
      getOrderedCategoryNames(userId, cycle.id, "INCOME"),
      getRecurringExpenseOptions(userId),
      // Filtered by id, not name -- a name alone can collide across types
      // (e.g. an "Other" Expense category and a distinct "Other" Income
      // one), so the filter dropdown's options need to stay unambiguous.
      prisma.expenseCategory.findMany({
        where: { userId },
        select: { id: true, name: true },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
      // For TransactionFilters' quincena selector -- current cycle plus a
      // handful of recent closed ones. Only what a <select> needs, not the
      // heavier getRecentCycles (which also eager-loads every transaction/
      // income entry for financials math this page has no use for).
      prisma.budgetCycle.findMany({
        where: { userId },
        orderBy: { periodStart: "desc" },
        take: 6,
        select: { id: true, periodStart: true, periodEnd: true },
      }),
      getUserBudgetFrequency(userId),
    ]);

  const transactions: CycleTransactionSummary[] = rawTransactions.map((tx) =>
    toCycleTransactionSummary(tx, {
      cycleLabel: tx.cycle.label,
      isEditable: tx.cycle.status !== "CLOSED",
    }),
  );

  // Current cycle first (TransactionFilters relies on this order -- see its
  // own prop comment), even though periodStart-desc would normally already
  // put it there; explicit rather than assumed, since "most recent
  // periodStart" and "the draft/active cycle" are two different concepts
  // that only happen to agree here.
  const schedule = await getUserPaySchedule(userId);
  const cycleOptions = [
    cycle,
    ...recentCycles.filter((c) => c.id !== cycle.id),
  ].map((c) => ({ id: c.id, label: formatCycleRangeText(c, { includeYear: false }, budgetFrequency, schedule) }));

  // The summary line's "out"/"in" split -- over whatever's currently
  // filtered/listed, not the whole cycle's financials (a search/category/
  // type/quincena filter can narrow `transactions` below the full cycle).
  // A savings contribution counts as "out" here too -- it's still money
  // leaving this quincena's spendable balance, same convention HeroCard's
  // own safeToSpend uses (see its comment).
  let outTotal = 0;
  let inTotal = 0;
  for (const tx of transactions) {
    if (tx.type === "INCOME") inTotal += tx.amount;
    else outTotal += tx.amount;
  }

  return (
    <div className="home-page">
      <h1 className="page-title">{t.transactions.title}</h1>

      <TransactionFilters categories={allCategories} cycles={cycleOptions} />
      {/* Breakdown is a VIEW of this same activity (a pie chart instead
          of a list), not a separate concept -- see the Balboa fix list's
          batch 11.3. Sits below the filters (not in the header) since it
          visualizes whatever they currently select. */}
      <Link href="/transactions/breakdown" className="button transaction-breakdown-cta">
        <PieChart size={17} aria-hidden="true" />
        {t.transactions.breakdownCta}
      </Link>
      {transactions.length > 0 && (
        <div className="transaction-summary-line">
          <span>{t.transactions.count(transactions.length)}</span>
          <span className="transaction-summary-totals">
            {outTotal > 0 && <span className="transaction-summary-out">−{formatCurrency(outTotal)}</span>}
            {outTotal > 0 && inTotal > 0 && " · "}
            {inTotal > 0 && <span className="transaction-summary-in">+{formatCurrency(inTotal)}</span>}
          </span>
        </div>
      )}
      <TransactionList
        transactions={transactions}
        expenseCategoryNames={expenseCategoryNames}
        savingsCategoryNames={savingsCategoryNames}
        incomeCategoryNames={incomeCategoryNames}
        recurringOptions={recurringOptions}
        cycleStartDate={formatCycleLabel(cycle.periodStart)}
        emptyMessage={
          q || type || category || cycleId
            ? t.transactions.noMatch
            : t.transactions.noneYet
        }
        groupByDate
        highlightIds={highlightIds}
      />
      <InsightPromptHost prompt={prompt} userId={userId} />
    </div>
  );
}
