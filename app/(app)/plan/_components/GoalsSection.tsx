"use client";

import { EmptyState } from "../../_components/EmptyState";
import { AddGoalSheet } from "../../goals/_components/AddGoalSheet";
import { GoalRow } from "../../goals/_components/GoalRow";
import type { GoalWithProgress } from "@/lib/goals";
import type { PaySchedule } from "@/lib/payday-schedule";
import { useT } from "@/app/_components/LocaleProvider";

/** Extracted from the old standalone /goals page, unchanged, for Plan's second section -- see the Balboa fix list's batch 11: Recurring and Goals both answer "what did I plan to do with this paycheck," both are edited rarely and read often, so they now share one screen instead of each costing their own nav slot. */
export function GoalsSection({
  goals,
  savingsCategoryNames,
  schedule,
}: {
  goals: GoalWithProgress[];
  savingsCategoryNames: string[];
  schedule: PaySchedule | null;
}) {
  const t = useT();
  return (
    <>
      <div className="section-header-row">
        <h2 style={{ marginBottom: 0, flex: "1 1 auto", minWidth: 0 }}>{t.plan.goals.title}</h2>
        <AddGoalSheet categoryNames={savingsCategoryNames} />
      </div>
      {goals.length === 0 && <EmptyState>{t.plan.goals.empty}</EmptyState>}
      <div className="goal-list">
        {goals.map((goal) => (
          <GoalRow key={goal.categoryId} goal={goal} categoryNames={savingsCategoryNames} schedule={schedule} />
        ))}
      </div>
    </>
  );
}
