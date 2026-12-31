import { cache } from "react";
import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import { prisma } from "./prisma";
import { patternFromColumns, resolvePaySchedule, type PaySchedule } from "./payday-schedule";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * The user's pay schedule, learned from the start dates of their latest
 * cycles begun with "I just got paid". The account's earliest cycle never
 * counts: it was started by signing up, or by "Erase all cycles" (which
 * deletes every cycle and starts one fresh). Null for monthly budgets.
 * Computed on every read, so a new job's paydays are picked up as the
 * taps come in.
 */
export async function getPaySchedule(db: Db, userId: string): Promise<PaySchedule | null> {
  const [user, latest, earliest] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { budgetFrequency: true, payPatternFirstDay: true, payPatternSecondDay: true },
    }),
    db.budgetCycle.findMany({
      where: { userId },
      orderBy: { periodStart: "desc" },
      take: 7,
      select: { id: true, periodStart: true },
    }),
    db.budgetCycle.findFirst({ where: { userId }, orderBy: { periodStart: "asc" }, select: { id: true } }),
  ]);
  if (user.budgetFrequency === "MONTHLY") return null;
  const taps = latest.filter((c) => c.id !== earliest?.id).map((c) => c.periodStart);
  return resolvePaySchedule(taps, patternFromColumns(user.payPatternFirstDay, user.payPatternSecondDay));
}

/** Once per request, for pages (several loaders on a page share it). */
export const getUserPaySchedule = cache((userId: string) => getPaySchedule(prisma, userId));
