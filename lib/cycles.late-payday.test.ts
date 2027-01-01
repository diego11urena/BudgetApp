import { randomUUID } from "crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "./prisma";
import { closeCycleAndStartNext, countTransactionsMovingOnClose, findCycleForDate } from "./cycles";
import { getCycleFinancials } from "./cycle-financials";
import { getRecurringExpensesForCycle } from "./recurring-expenses";

function panama(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

// "I just got paid" tapped late, with the real (earlier) pay date picked:
// everything dated on or after that day belongs to the new cycle.
describe.skipIf(!process.env.DATABASE_URL)("closing a cycle with a past pay date", () => {
  let userId: string;

  beforeEach(async () => {
    userId = (await prisma.user.create({ data: { email: `late-payday-${randomUUID()}@example.test` } })).id;
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
  });

  async function seed() {
    const cycle = await prisma.budgetCycle.create({
      data: { userId, label: "2026-10-01", periodStart: panama(2026, 10, 1), status: "ACTIVE" },
    });
    const bills = await prisma.expenseCategory.create({ data: { userId, name: "Bills", type: "EXPENSE" } });
    const savings = await prisma.expenseCategory.create({ data: { userId, name: "Trip", type: "SAVINGS" } });
    // Carried into every cycle, and a one-time bill that lives only in this cycle.
    const internet = await prisma.recurringExpense.create({
      data: { userId, categoryId: bills.id, name: "Internet", amount: 40, recurring: true, dueDay: 9 },
    });
    const repair = await prisma.recurringExpense.create({
      data: { userId, categoryId: bills.id, name: "Repair", amount: 120, recurring: false, dueDay: 10 },
    });
    for (const bill of [internet, repair]) {
      await prisma.cycleRecurringExpense.create({
        data: { cycleId: cycle.id, recurringExpenseId: bill.id, targetAmount: bill.amount },
      });
    }

    const tx = (data: {
      type: "EXPENSE" | "INCOME" | "SAVINGS";
      name: string;
      amount: number;
      day: number;
      expenseCategoryId?: string;
      recurringExpenseId?: string;
      importSource?: "GMAIL";
      sourceMessageId?: string;
    }) => {
      const { day, ...rest } = data;
      return prisma.cycleTransaction.create({
        data: { cycleId: cycle.id, userId, occurredAt: panama(2026, 10, day), ...rest },
      });
    };
    const before = await tx({ type: "EXPENSE", name: "Groceries before payday", amount: 30, day: 7 });
    const moving = [
      await tx({ type: "EXPENSE", name: "Lunch on payday", amount: 12, day: 8 }),
      await tx({ type: "INCOME", name: "Side job", amount: 200, day: 9 }),
      await tx({ type: "SAVINGS", name: "Trip", amount: 50, day: 9, expenseCategoryId: savings.id }),
      await tx({ type: "EXPENSE", name: "Internet", amount: 40, day: 9, expenseCategoryId: bills.id, recurringExpenseId: internet.id }),
      await tx({ type: "EXPENSE", name: "Repair", amount: 120, day: 10, expenseCategoryId: bills.id, recurringExpenseId: repair.id }),
      await tx({ type: "EXPENSE", name: "Super 99", amount: 25, day: 10, importSource: "GMAIL", sourceMessageId: `msg-${randomUUID()}` }),
    ];
    return { cycle, before, moving, internet, repair };
  }

  it("moves everything dated on or after the pay date into the new cycle, and the count shown first matches", async () => {
    const { cycle, before, moving } = await seed();
    const payDate = panama(2026, 10, 8);

    expect(await countTransactionsMovingOnClose(cycle, payDate)).toBe(moving.length);

    const { closedCycle, newCycle, movedCount } = await closeCycleAndStartNext(userId, payDate);
    expect(movedCount).toBe(moving.length);

    const rows = await prisma.cycleTransaction.findMany({ where: { userId } });
    const cycleOf = (id: string) => rows.find((r) => r.id === id)!.cycleId;
    expect(cycleOf(before.id)).toBe(closedCycle.id);
    for (const t of moving) expect(cycleOf(t.id), t.name).toBe(newCycle.id);

    // Every transaction sits in the cycle its date belongs to -- so a later edit won't move it.
    for (const row of rows) {
      expect((await findCycleForDate(userId, row.occurredAt))?.id, row.name).toBe(row.cycleId);
    }

    const [oldTotals, newTotals] = await Promise.all([getCycleFinancials(closedCycle.id), getCycleFinancials(newCycle.id)]);
    expect(oldTotals.totalExpenses).toBe(30);
    expect(newTotals.totalExpenses).toBe(12 + 40 + 120 + 25);
    expect(newTotals.totalSavings).toBe(50);
  });

  it("moved bill payments still count as paid in the new cycle; a one-time bill moves with its payment", async () => {
    const { internet, repair } = await seed();
    const { closedCycle, newCycle } = await closeCycleAndStartNext(userId, panama(2026, 10, 8));

    const now = panama(2026, 10, 12);
    const billsIn = async (cycleId: string) =>
      (await getRecurringExpensesForCycle(userId, cycleId, { computeSuggestions: false, now })).flatMap((c) => c.expenses);

    const inNew = await billsIn(newCycle.id);
    expect(inNew.find((b) => b.id === internet.id)).toMatchObject({ actual: 40, status: "paid" });
    expect(inNew.find((b) => b.id === repair.id)).toMatchObject({ actual: 120, status: "paid" });

    // The one-time repair was paid in the new cycle, so the old one no longer lists it as unpaid.
    const inOld = await billsIn(closedCycle.id);
    expect(inOld.find((b) => b.id === repair.id)).toBeUndefined();
    // Internet carries into every cycle, so the old cycle keeps its own entry.
    expect(inOld.find((b) => b.id === internet.id)).toMatchObject({ actual: 0 });
  });

  it("closing with today's date moves only today's transactions", async () => {
    const { cycle } = await seed();
    expect(await countTransactionsMovingOnClose(cycle, panama(2026, 10, 10))).toBe(2);
    const { movedCount } = await closeCycleAndStartNext(userId, panama(2026, 10, 10));
    expect(movedCount).toBe(2);
  });
});
