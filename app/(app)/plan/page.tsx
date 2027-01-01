import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getOrCreateDraftCycle } from "@/lib/cycles";
import { getOrderedCategoryNames } from "@/lib/category-order";
import { getRecurringExpensesForCycle, summarizeRecurringExpenses } from "@/lib/recurring-expenses";
import { getGoalsWithProgress } from "@/lib/goals";
import { getUserPaySchedule } from "@/lib/pay-schedule";
import { RecurringSection } from "./_components/RecurringSection";
import { GoalsSection } from "./_components/GoalsSection";
import { getRequestLocale } from "@/lib/i18n/locale";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { parsePrompt } from "@/lib/insight-prompts";
import { InsightPromptHost } from "../_components/insights/InsightPromptHost";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDictionary(await getRequestLocale());
  return { title: t.plan.metaTitle };
}

/**
 * Recurring (was /budget, "Recurring Expenses") and Goals (was /goals)
 * merged onto one screen -- see the Balboa fix list's batch 11.3/11.5.
 * Both answer "what did I plan to do with this paycheck," both are
 * checked often but edited rarely (once or twice a month for recurring
 * expenses, once for goals), and splitting them cost two of the app's
 * five nav slots for that low a change frequency.
 */
export default async function PlanPage({
  searchParams,
}: {
  /** An insight's follow-up prompt (see lib/insight-prompts.ts). */
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const t = getDictionary(await getRequestLocale());

  const cycle = await getOrCreateDraftCycle(userId);
  const [recurringExpenseCategories, expenseCategoryNames, goals, savingsCategoryNames, schedule] = await Promise.all([
    getRecurringExpensesForCycle(userId, cycle.id),
    getOrderedCategoryNames(userId, cycle.id, "EXPENSE"),
    getGoalsWithProgress(userId, cycle.id),
    getOrderedCategoryNames(userId, cycle.id, "SAVINGS"),
    getUserPaySchedule(userId),
  ]);

  return (
    <div className="home-page plan-page">
      <h1 className="page-title">{t.plan.title}</h1>

      <div className="dashboard-section dashboard-section--plain plan-section">
        <GoalsSection goals={goals} savingsCategoryNames={savingsCategoryNames} schedule={schedule} />
      </div>

      <div className="dashboard-section dashboard-section--plain plan-section">
        <RecurringSection
          categories={recurringExpenseCategories}
          categoryNames={expenseCategoryNames}
          summary={summarizeRecurringExpenses(recurringExpenseCategories)}
        />
      </div>
      <InsightPromptHost prompt={parsePrompt(await searchParams)} userId={userId} />
    </div>
  );
}
