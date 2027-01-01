import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { expectedPaychecksPerCycle, daysUntilSecondPaycheck } from "@/lib/paycheck-schedule";
import {
  getAdjacentCycles,
  getOrCreateDraftCycle,
  getRecentCycles,
  getUserBudgetFrequency,
  getUserPayFrequency,
  getActiveIncomeSource,
} from "@/lib/cycles";
import { getCycleFinancials, summarizeCycleFinancials } from "@/lib/cycle-financials";
import { getOrderedCategoryNames } from "@/lib/category-order";
import { generateInsights } from "@/lib/insights";
import { getInsightMemory } from "@/lib/insight-memory";
import { getRecurringExpenseOptions, getRecurringExpensesForCycle, summarizeRecurringExpenses } from "@/lib/recurring-expenses";
import { getGoalsWithProgress } from "@/lib/goals";
import { getNeedsAttentionTransactions } from "@/lib/needs-attention";
import { addDays, formatCycleLabel, nowInPanama } from "@/lib/pay-date";
import { formatCycleRangeLabel, formatMonthLabel, formatShortDate } from "@/lib/format";
import { cyclePace, cycleTimeline } from "@/lib/payday-schedule";
import { getUserPaySchedule } from "@/lib/pay-schedule";
import Link from "next/link";
import { Header } from "./_components/Header";
import { HeroCard } from "./_components/HeroCard";
import { StatGrid } from "./_components/StatGrid";
import { TopCategoriesChart } from "./_components/TopCategoriesChart";
import { InsightsCard } from "./_components/InsightsCard";
import { NeedsAttentionBanner } from "./_components/NeedsAttentionBanner";
import { PaydayOverdueBanner } from "./_components/PaydayOverdueBanner";
import { TransactionList } from "../_components/TransactionList";
import { prisma } from "@/lib/prisma";
import { getRequestLocale } from "@/lib/i18n/locale";
import { getDictionary, resolveVocab } from "@/lib/i18n/get-dictionary";
import { parsePrompt } from "@/lib/insight-prompts";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDictionary(await getRequestLocale());
  return { title: t.dashboard.metaTitle };
}

export default async function DashboardPage({
  searchParams,
}: {
  /** An insight's follow-up prompt (see lib/insight-prompts.ts) -- Home hosts the uncategorized one. */
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const locale = await getRequestLocale();
  const t = getDictionary(locale);

  const cycle = await getOrCreateDraftCycle(userId);

  // Everything below only depends on `cycle`/`userId`, not on each other --
  // one Promise.all instead of a waterfall of sequential awaits (matching
  // the pattern history/[cycleId]/page.tsx already uses). insights (sync,
  // below) is the one thing that has to wait for several of these results.
  const [
    financials,
    { previous: previousCycle },
    expenseCategoryNames,
    savingsCategoryNames,
    incomeCategoryNames,
    recurringOptions,
    recentCycles,
    // computeSuggestions: false -- Insights only needs paid/unpaid status
    // and dollar amounts, not this cycle's best-effort match suggestions
    // (that's the Recurring Expenses tab's own concern, not something an
    // Insight line surfaces or acts on).
    recurringExpenseCategories,
    goals,
    needsAttentionTransactions,
    budgetFrequency,
    payFrequency,
    activeIncomeSource,
    insightMemory,
    schedule,
  ] = await Promise.all([
    getCycleFinancials(cycle.id),
    getAdjacentCycles(userId, cycle),
    getOrderedCategoryNames(userId, cycle.id, "EXPENSE"),
    getOrderedCategoryNames(userId, cycle.id, "SAVINGS"),
    getOrderedCategoryNames(userId, cycle.id, "INCOME"),
    getRecurringExpenseOptions(userId),
    // 8, not the default 5: the insights streak and category averages look back up to 7 closed cycles.
    getRecentCycles(userId, 8),
    getRecurringExpensesForCycle(userId, cycle.id, { computeSuggestions: false }),
    getGoalsWithProgress(userId, cycle.id),
    getNeedsAttentionTransactions(cycle.id),
    getUserBudgetFrequency(userId),
    getUserPayFrequency(userId),
    getActiveIncomeSource(prisma, userId),
    getInsightMemory(userId),
    getUserPaySchedule(userId),
  ]);

  // Exclusive neighbor boundary -> inclusive HTML date-input min, same
  // conversion /history/[cycleId]/page.tsx uses -- so "Edit"'s date picker
  // and assessPayDateChange's own boundary check can never disagree about
  // the earliest valid pay date for this cycle.
  const previousBoundDate = previousCycle ? formatCycleLabel(addDays(previousCycle.periodStart, 1)) : null;

  const closedCycles = recentCycles.filter((c) => c.status === "CLOSED" && c.id !== cycle.id);
  const previousClosedFinancials = closedCycles.map((c) =>
    summarizeCycleFinancials(c.incomeEntries, c.transactions),
  );

  const recurringExpensesSummary = summarizeRecurringExpenses(recurringExpenseCategories);

  // The one source of this cycle's dates (lib/payday-schedule.ts): the
  // learned next payday, an estimate, or -- first cycle -- neither.
  const timeline = cycleTimeline(cycle, budgetFrequency, schedule, nowInPanama());
  // "ended" once the expected payday has come without the user tapping
  // "I just got paid" -- the banner asks, it never closes the cycle itself.
  const pace = cyclePace(timeline, {
    now: new Date(),
    amountLeft: financials.amountLeft,
    totalExpenses: financials.totalExpenses,
  });
  const dateRangeLabel = formatCycleRangeLabel(cycle.periodStart, timeline.hasExactEnd ? timeline.end : null, locale);

  // How many paychecks this cycle expects, and whether they are all in.
  // Only a MONTHLY budget paired with twice-monthly pay ever expects two;
  // see lib/paycheck-schedule.ts for the matrix.
  const expectedPaychecks = expectedPaychecksPerCycle(payFrequency, budgetFrequency);
  // The configured per-cycle pay, used to prefill the log-paycheck sheet.
  // Read from IncomeSource rather than averaging what's already logged:
  // "your usual paycheck" is the number the user set up, and averaging
  // would drift every time an unusual month was logged.
  const usualPaycheck = activeIncomeSource ? activeIncomeSource.netPayAmount.toNumber() : 0;
  const allPaychecksIn = financials.paycheckCount >= expectedPaychecks;
  const secondPaycheckInDays = allPaychecksIn
    ? null
    : daysUntilSecondPaycheck(new Date(), cycle.periodStart, payFrequency, budgetFrequency);
  // "September" -- the single close action names the month it closes.
  const periodName = formatMonthLabel(cycle.periodStart, locale);

  const openNeedsAttention = parsePrompt(await searchParams)?.kind === "uncategorized";

  const insights = generateInsights(financials, previousClosedFinancials, {
    cycleId: cycle.id,
    memory: insightMemory,
    needsCategoryCount: needsAttentionTransactions.filter((tx) => tx.needsCategory).length,
    recurringExpenseNames: recurringOptions.map((o) => o.name),
    lastClosedCycleId: closedCycles[0]?.id,
    timeline,
    schedule,
    recurringExpenseCategories,
    goals,
    budgetFrequency,
    vocab: resolveVocab(t, budgetFrequency),
    locale,
    t: t.insights,
  });

  // A goal counts as "funded" once savedSoFar has reached its own target --
  // StatGrid's Saved tile sub-line, and only meaningful for goals that
  // actually have a target set (lifetimeTargetAmount > 0).
  const fundedGoalsCount = goals.filter(
    (g) => g.lifetimeTargetAmount > 0 && g.savedSoFar >= g.lifetimeTargetAmount,
  ).length;

  return (
    <div className="home-page">
      <Header
        name={session.user.name}
        currentPayAmount={financials.baseIncome}
        currentPayDate={formatCycleLabel(cycle.periodStart)}
        cycleId={cycle.id}
        previousBoundDate={previousBoundDate}
        dateRangeLabel={dateRangeLabel}
        budgetFrequency={budgetFrequency}
      />

      {/* Action-required banners (missing category, missing description)
          always render first — they're calls to action, something the
          user actually needs to do. HeroCard comes next: it's the number
          that anchors the whole screen, so it belongs above the fold on a
          real phone, not pushed under a card whose own text used to repeat
          that exact number. Insights follows -- context on that number,
          not a substitute for it. */}
      {needsAttentionTransactions.length > 0 && (
        <div className="dashboard-section dashboard-section--plain">
          <NeedsAttentionBanner
            transactions={needsAttentionTransactions}
            expenseCategoryNames={expenseCategoryNames}
            incomeCategoryNames={incomeCategoryNames}
            savingsCategoryNames={savingsCategoryNames}
            recurringOptions={recurringOptions}
            initiallyOpen={openNeedsAttention}
            // Remounts when the insight is tapped -- it links to Home itself.
            key={openNeedsAttention ? "from-insight" : "banner"}
          />
        </div>
      )}

      {/* Always mounted, regardless of pace.phase -- see PaydayOverdueBanner's
          own doc comment for why gating its mount (rather than just its
          trigger's visibility) on this same server-derived condition would
          wipe its in-flight confirm/closed-summary state the moment
          justGotPaidAction succeeds and this very page re-fetches. No
          wrapping div here -- HeroCardActions owns its own
          .dashboard-section internally, rendered only alongside its
          button, never on its own (see its own doc comment for why an
          always-present empty one broke e2e's generic .dashboard-section
          waits elsewhere on this page).

          isOverdue forced false for MONTHLY -- rollover is manual-only
          there (no auto-detected nudge), via the explicit "Close this
          month" button HeroCardActions' link variant already renders for
          a MONTHLY account. */}
      <PaydayOverdueBanner
        expectedPayday={timeline.kind === "known" ? timeline.nextPayday : null}
        cycleStartDate={formatCycleLabel(cycle.periodStart)}
        isOverdue={(timeline.kind === "known" || timeline.kind === "estimated") && pace.phase === "ended"}
      />

      {/* A brand-new account otherwise has three half-empty cards below
          (no top category, no recent activity, no recurring/goals
          paid-count) and nothing telling a first-time user what to
          actually do about it -- see the Balboa fix list's batch 11.7. */}
      {financials.transactions.length === 0 && recurringExpensesSummary.totalCount === 0 && goals.length === 0 && (
        <div className="dashboard-section dashboard-section--plain">
          <p className="banner banner--good" role="status">
            {t.dashboard.tapToLogFirst}
          </p>
        </div>
      )}

      <div className="dashboard-section dashboard-section--plain">
        <HeroCard
          amountLeft={financials.amountLeft}
          timeline={timeline}
          totalExpenses={financials.totalExpenses}
          pendingRecurring={recurringExpensesSummary.pendingAmount}
          budgetFrequency={budgetFrequency}
          baseIncome={financials.baseIncome}
          allPaychecksIn={allPaychecksIn}
          expectedPaychecks={expectedPaychecks}
          paycheckCount={financials.paycheckCount}
          usualPaycheck={usualPaycheck}
          extraIncome={financials.extraIncome}
          totalSavings={financials.totalSavings}
          dateRangeLabel={dateRangeLabel}
          secondPaycheckInDays={secondPaycheckInDays}
          periodName={periodName}
        />
      </div>

      <div className="dashboard-section dashboard-section--plain">
        <StatGrid
          baseIncome={financials.baseIncome}
          paycheckCount={financials.paycheckCount}
          expectedPaychecks={expectedPaychecks}
          firstPaycheckDate={formatShortDate(cycle.periodStart, locale)}
          extraIncome={financials.extraIncome}
          spent={financials.totalExpenses}
          saved={financials.totalSavings}
          fundedGoalsCount={fundedGoalsCount}
          recurringExpenses={recurringExpensesSummary}
          budgetFrequency={budgetFrequency}
        />
      </div>

      <div className="dashboard-section">
        <TopCategoriesChart
          categories={financials.topCategories}
          title={t.dashboard.whereItsGoing}
          badge={t.dashboard.top6Badge}
          budgetFrequency={budgetFrequency}
        />
      </div>

      {/* InsightsCard itself renders null when there's nothing to say, so
          this costs nothing for a user with no insights yet. Below the
          chart now, not above it -- context on the numbers above, not a
          substitute for them (see the design system handoff's Home spec). */}
      <div className="dashboard-section dashboard-section--plain">
        <InsightsCard insights={insights} />
      </div>

      <div className="dashboard-section">
        <div className="section-header-row">
          <h2 style={{ marginBottom: 0 }}>{t.dashboard.recent}</h2>
          {financials.transactions.length > 3 && (
            <Link href="/transactions" className="section-header-link">
              {t.dashboard.seeAll}
            </Link>
          )}
        </div>
        <TransactionList
          transactions={financials.transactions.slice(0, 3)}
          expenseCategoryNames={expenseCategoryNames}
          savingsCategoryNames={savingsCategoryNames}
          incomeCategoryNames={incomeCategoryNames}
          recurringOptions={recurringOptions}
          cycleStartDate={formatCycleLabel(cycle.periodStart)}
        />
      </div>
    </div>
  );
}
