import { randomUUID } from "crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "./prisma";
import { getPaySchedule } from "./pay-schedule";
import { cycleTimeline } from "./payday-schedule";

function panama(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

describe.skipIf(!process.env.DATABASE_URL)("getPaySchedule", () => {
  let userId: string;

  beforeEach(async () => {
    userId = (await prisma.user.create({ data: { email: `pay-schedule-${randomUUID()}@example.test` } })).id;
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: userId } });
  });

  /** A signup cycle on `signup`, then one cycle per tap (each closes the previous one). */
  async function seed(signup: Date, taps: Date[]) {
    const starts = [signup, ...taps];
    const ids: string[] = [];
    for (let i = 0; i < starts.length; i++) {
      const last = i === starts.length - 1;
      const cycle = await prisma.budgetCycle.create({
        data: {
          userId,
          label: starts[i].toISOString().slice(0, 10),
          periodStart: starts[i],
          periodEnd: last ? null : starts[i + 1],
          status: last ? "ACTIVE" : "CLOSED",
        },
      });
      ids.push(cycle.id);
    }
    return ids;
  }

  it("a brand-new account has no taps", async () => {
    await seed(panama(2026, 12, 3), []);
    expect(await getPaySchedule(prisma, userId)).toEqual({ kind: "none" });
  });

  it("learns 10/25 from taps and never uses the sign-up date", async () => {
    // Dec 3 fits no 10/25 payday: if it were counted, nothing would fit.
    await seed(panama(2026, 12, 3), [panama(2026, 12, 24), panama(2027, 1, 8)]);
    expect(await getPaySchedule(prisma, userId)).toEqual({
      kind: "known",
      pattern: { first: 10, second: 25 },
      corrected: false,
    });
  });

  it("one tap is only an estimate", async () => {
    await seed(panama(2026, 12, 3), [panama(2027, 1, 8)]);
    expect(await getPaySchedule(prisma, userId)).toEqual({ kind: "estimated" });
  });

  it("the cycle 'Erase all cycles' starts is never a tap", async () => {
    await seed(panama(2026, 12, 3), [panama(2026, 12, 24), panama(2027, 1, 8)]);
    // What eraseAllCyclesAction does: delete every cycle, start one fresh.
    await prisma.budgetCycle.deleteMany({ where: { userId } });
    await prisma.budgetCycle.create({ data: { userId, label: "2027-01-12", periodStart: panama(2027, 1, 12) } });
    expect(await getPaySchedule(prisma, userId)).toEqual({ kind: "none" });
  });

  it("editing past pay dates updates the pattern", async () => {
    const [signup, first, second] = await seed(panama(2026, 12, 3), [panama(2026, 12, 24), panama(2027, 1, 8)]);
    // The pay-date edit moves a cycle's start and the previous cycle's end together.
    await prisma.budgetCycle.update({ where: { id: signup }, data: { periodEnd: panama(2026, 12, 30) } });
    await prisma.budgetCycle.update({ where: { id: first }, data: { periodStart: panama(2026, 12, 30), periodEnd: panama(2027, 1, 15) } });
    await prisma.budgetCycle.update({ where: { id: second }, data: { periodStart: panama(2027, 1, 15) } });
    expect(await getPaySchedule(prisma, userId)).toEqual({
      kind: "known",
      pattern: { first: 15, second: 30 },
      corrected: false,
    });
  });

  it("uses only the latest 6 taps (a job change is picked up)", async () => {
    const old = [panama(2027, 1, 25), panama(2027, 2, 10), panama(2027, 2, 25), panama(2027, 3, 10)];
    const next = [panama(2027, 3, 30), panama(2027, 4, 15), panama(2027, 4, 30), panama(2027, 5, 15), panama(2027, 5, 29), panama(2027, 6, 15)];
    await seed(panama(2027, 1, 12), [...old, ...next]);
    expect(await getPaySchedule(prisma, userId)).toMatchObject({ kind: "known", pattern: { first: 15, second: 30 } });
  });

  it("a correction from Profile wins", async () => {
    await seed(panama(2026, 12, 3), [panama(2026, 12, 24), panama(2027, 1, 8)]);
    await prisma.user.update({ where: { id: userId }, data: { payPatternFirstDay: 15, payPatternSecondDay: 31 } });
    expect(await getPaySchedule(prisma, userId)).toEqual({
      kind: "known",
      pattern: { first: 15, second: "last" },
      corrected: true,
    });
  });

  it("a correction on a first cycle is marked, so an early payday isn't counted as received", async () => {
    await seed(panama(2027, 1, 23), []);
    await prisma.user.update({ where: { id: userId }, data: { payPatternFirstDay: 10, payPatternSecondDay: 25 } });
    const schedule = await getPaySchedule(prisma, userId);
    expect(schedule).toEqual({ kind: "known", pattern: { first: 10, second: 25 }, corrected: true, firstCycle: true });
    const tl = cycleTimeline({ periodStart: panama(2027, 1, 23), periodEnd: null }, "QUINCENAL", schedule, panama(2027, 1, 23));
    expect(tl.nextPayday?.toISOString().slice(0, 10)).toBe("2027-01-25");
  });

  it("monthly budgets have no pay schedule", async () => {
    await prisma.user.update({ where: { id: userId }, data: { budgetFrequency: "MONTHLY" } });
    await seed(panama(2026, 12, 3), [panama(2026, 12, 24), panama(2027, 1, 8)]);
    expect(await getPaySchedule(prisma, userId)).toBeNull();
  });
});
