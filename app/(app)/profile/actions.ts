"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { auth, signOut } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withActionErrorHandling, type ActionResult } from "@/lib/action-error";
import { THEME_COOKIE, THEME_VALUES, type ThemePreferenceValue } from "@/lib/theme";
import { LOCALE_COOKIE, isLocaleValue } from "@/lib/i18n/locale";
import type { BudgetFrequency } from "@/lib/quincena-pace";
import { patternFromColumns } from "@/lib/payday-schedule";
import type { IncomeFrequency } from "@/app/generated/prisma/client";

export const signOutAction = withActionErrorHandling(async function signOutAction() {
  await signOut({ redirectTo: "/login" });
});

/**
 * DB is the source of truth (so the preference follows the user across
 * devices); the cookie is a read-side cache the root layout uses to
 * render the right [data-theme] attribute server-side without a DB
 * round trip on every single request. Kept in sync on every write here.
 */
export const setThemeAction = withActionErrorHandling(async function setThemeAction(
  formData: FormData,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const raw = formData.get("theme");
  if (typeof raw !== "string" || !THEME_VALUES.includes(raw as ThemePreferenceValue)) {
    return { error: "Invalid theme" };
  }
  const theme = raw as ThemePreferenceValue;

  await prisma.user.update({
    where: { id: session.user.id },
    data: { theme: theme.toUpperCase() as "SYSTEM" | "LIGHT" | "DARK" },
  });

  const cookieStore = await cookies();
  cookieStore.set(THEME_COOKIE, theme, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
});

/**
 * Same DB-is-source-of-truth / cookie-is-read-cache split as
 * setThemeAction above. Unlike theme there's no "system" option to defer
 * to -- just an explicit en/es choice.
 */
export const setLocaleAction = withActionErrorHandling(async function setLocaleAction(
  formData: FormData,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const raw = formData.get("locale");
  if (!isLocaleValue(raw)) {
    return { error: "Invalid language" };
  }

  await prisma.user.update({
    where: { id: session.user.id },
    data: { locale: raw.toUpperCase() as "EN" | "ES" },
  });

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, raw, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
});

const BUDGET_FREQUENCY_VALUES: BudgetFrequency[] = ["QUINCENAL", "MONTHLY"];

/**
 * No cookie, unlike setThemeAction/setLocaleAction above -- budgetFrequency
 * only ever matters once a request is already authenticated (pace/carry-
 * forward math, the copy sweep's period vocab), never on an anonymous
 * pre-auth request the way theme/locale are read on every page load, so a
 * straight per-request DB read (see lib/cycles.ts's getUserBudgetFrequency) is
 * simpler and sufficient -- no read-side cache needed at the page level.
 *
 * The root layout's own read is a different story: it feeds
 * LocaleProvider's client context (useBudgetFrequency/useVocab), and
 * without an explicit layout revalidation here, Next.js's client Router
 * Cache can keep serving the already-rendered root layout (with the OLD
 * budgetFrequency baked into that context) across subsequent
 * navigations, even though every individual PAGE does its own fresh DB
 * read and renders correctly. theme/locale don't need this because
 * mutating their cookie already triggers Next's own automatic
 * invalidation -- budgetFrequency deliberately has no cookie, so it needs
 * this explicit revalidatePath("/", "layout") instead.
 *
 * QUINCENAL is rejected outright (not silently coerced to MONTHLY) when
 * the account's payFrequency is MONTHLY -- a once-a-month earner has no
 * second paycheck to split a quincena around, so this combination is
 * simply not supported. PayAndBudgetFrequencyRows' own picker already
 * disables that option client-side; this is the server-side backstop
 * against a direct action call bypassing it.
 */
export const setBudgetFrequencyAction = withActionErrorHandling(async function setBudgetFrequencyAction(
  formData: FormData,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const raw = formData.get("budgetFrequency");
  if (typeof raw !== "string" || !BUDGET_FREQUENCY_VALUES.includes(raw as BudgetFrequency)) {
    return { error: "Invalid budget frequency" };
  }
  const budgetFrequency = raw as BudgetFrequency;

  if (budgetFrequency === "QUINCENAL") {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: { payFrequency: true },
    });
    if (user.payFrequency === "MONTHLY") {
      return { error: "Monthly pay frequency requires monthly budget frequency" };
    }
  }

  await prisma.user.update({
    where: { id: session.user.id },
    data: { budgetFrequency },
  });

  revalidatePath("/", "layout");
});

const PAY_FREQUENCY_VALUES: IncomeFrequency[] = ["MONTHLY", "SEMIMONTHLY"];

/**
 * Same no-cookie reasoning as setBudgetFrequencyAction -- purely
 * descriptive (see User.payFrequency's own schema comment), never read
 * pre-auth. Unlike that action, this one still needs revalidatePath: MONTHLY
 * here forces budgetFrequency to MONTHLY too (a once-a-month earner has no
 * second paycheck to split a quincena around), and *that* field does feed
 * the root layout's LocaleProvider context.
 */
export const setIncomeFrequencyAction = withActionErrorHandling(async function setIncomeFrequencyAction(
  formData: FormData,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const raw = formData.get("payFrequency");
  if (typeof raw !== "string" || !PAY_FREQUENCY_VALUES.includes(raw as IncomeFrequency)) {
    return { error: "Invalid pay frequency" };
  }
  const payFrequency = raw as IncomeFrequency;

  await prisma.user.update({
    where: { id: session.user.id },
    data: payFrequency === "MONTHLY" ? { payFrequency, budgetFrequency: "MONTHLY" } : { payFrequency },
  });

  if (payFrequency === "MONTHLY") {
    revalidatePath("/", "layout");
  }
});

/**
 * Deletes the user row; every table hanging off it cascades (see
 * schema.prisma's onDelete: Cascade relations), so this is the whole
 * account. Other devices' sessions die on their next request too --
 * lib/auth.ts's session() callback treats a missing user as logged out.
 */
export const deleteAccountAction = withActionErrorHandling(async function deleteAccountAction(): Promise<
  ActionResult | undefined
> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  await prisma.user.deleteMany({ where: { id: session.user.id } });
  await signOut({ redirectTo: "/" });
});

/**
 * The optional payday correction from Profile (lib/payday-schedule.ts):
 * "auto" clears it so paydays are learned again; otherwise "10-25" or
 * "15-last". Stored in the two optional User columns, 31 = last day.
 */
export const setPaydayPatternAction = withActionErrorHandling(async function setPaydayPatternAction(
  formData: FormData,
): Promise<ActionResult | undefined> {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const raw = formData.get("pattern");
  let columns: { payPatternFirstDay: number | null; payPatternSecondDay: number | null };
  if (raw === "auto") {
    columns = { payPatternFirstDay: null, payPatternSecondDay: null };
  } else {
    const match = typeof raw === "string" ? /^(\d{1,2})-(\d{1,2}|last)$/.exec(raw) : null;
    const first = match ? Number(match[1]) : NaN;
    const second = match ? (match[2] === "last" ? 31 : Number(match[2])) : NaN;
    if (!patternFromColumns(first, second)) {
      return { error: "Invalid paydays" };
    }
    columns = { payPatternFirstDay: first, payPatternSecondDay: second };
  }

  await prisma.user.update({ where: { id: session.user.id }, data: columns });
  revalidatePath("/", "layout");
});
