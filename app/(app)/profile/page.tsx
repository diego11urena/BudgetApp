import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DevResetButton } from "./_components/DevResetButton";
import { GmailRow } from "./_components/GmailRow";
import { EraseCyclesButton } from "./_components/EraseCyclesButton";
import { DeleteAccountButton } from "./_components/DeleteAccountButton";
import { ThemeRow } from "./_components/ThemeRow";
import { LanguageRow } from "./_components/LanguageRow";
import { PayAndBudgetFrequencyRows } from "./_components/PayAndBudgetFrequencyRows";
import { PaydaysRow } from "./_components/PaydaysRow";
import { getUserPaySchedule } from "@/lib/pay-schedule";
import { signOutAction } from "./actions";
import { resetOnboardingAction } from "./dev-actions";
import type { ThemePreferenceValue } from "@/lib/theme";
import type { LocaleValue } from "@/lib/i18n/locale";
import type { BudgetFrequency } from "@/lib/quincena-pace";
import type { IncomeFrequency } from "@/app/generated/prisma/client";
import { getRequestLocale } from "@/lib/i18n/locale";
import { getDictionary, resolveVocab } from "@/lib/i18n/get-dictionary";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDictionary(await getRequestLocale());
  return { title: t.profile.metaTitle };
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }
  const userId = session.user.id;
  const { gmail } = await searchParams;
  const locale = await getRequestLocale();
  const t = getDictionary(locale);

  const [user, gmailConnection, pastCycleCount, schedule] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        createdAt: true,
        theme: true,
        locale: true,
        budgetFrequency: true,
        payFrequency: true,
      },
    }),
    prisma.gmailConnection.findUnique({
      where: { userId },
      select: { googleEmail: true, lastSyncedAt: true, lastSyncError: true },
    }),
    prisma.budgetCycle.count({ where: { userId, status: "CLOSED" } }),
    getUserPaySchedule(userId),
  ]);

  const initial = user?.name?.trim().charAt(0).toUpperCase() || "?";
  const initialTheme = (user?.theme.toLowerCase() ?? "system") as ThemePreferenceValue;
  const initialLocale = (user?.locale.toLowerCase() ?? locale) as LocaleValue;
  const initialBudgetFrequency = (user?.budgetFrequency ?? "QUINCENAL") as BudgetFrequency;
  const initialPayFrequency = (user?.payFrequency ?? "SEMIMONTHLY") as IncomeFrequency;
  const vocab = resolveVocab(t, initialBudgetFrequency);

  return (
    <div className="home-page profile-page">
      <h1 className="page-title">{t.profile.title}</h1>

      <div className="profile-identity">
        <span className="profile-avatar" aria-hidden="true">
          {initial}
        </span>
        <div>
          <p className="profile-name">{user?.name}</p>
          <p className="field-hint">{user?.email}</p>
          <p className="profile-member-since">
            {t.profile.memberSince(
              user?.createdAt.toLocaleDateString(locale === "es" ? "es-PA" : "en-US", {
                month: "long",
                year: "numeric",
              }) ?? "",
            )}
          </p>
        </div>
      </div>

      {(gmail === "error" || gmail === "rate_limited") && (
        <p className="error-text profile-inline-error">
          {gmail === "error" ? t.profile.gmailError : t.profile.gmailRateLimited}
        </p>
      )}

      <section className="profile-group">
        <p className="profile-section-label">{t.profile.yourData}</p>
        <div className="dashboard-section profile-card">
          <Link href="/history" className="line-item line-item--link">
            <span>{t.profile.pastQuincenas(vocab)}</span>
            <span className="profile-row-trailing">
              {pastCycleCount > 0 && <span className="profile-row-count">{pastCycleCount}</span>}
              <ChevronRight size={18} aria-hidden="true" />
            </span>
          </Link>
          <GmailRow connection={gmailConnection} />
          <Link href="/profile/categories" className="line-item line-item--link">
            <span>{t.profile.manageCategories}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
          {/* Plain <a>: a file download, not a page navigation. */}
          <a href="/api/export" download className="line-item line-item--link">
            <span>{t.profile.exportData}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Preferences is its own card between Your data and Account, per
          the Profile spec -- these four rows used to sit at the bottom of
          Your data, which lumped "things you can change about the app"
          in with "places your data lives". Same components and the same
          optimistic behavior; only the grouping and the row layout
          change. */}
      <section className="profile-group">
        <p className="profile-section-label">{t.profile.preferences}</p>
        <div className="dashboard-section profile-card">
          <ThemeRow initialTheme={initialTheme} />
          <LanguageRow initialLocale={initialLocale} />
          <PayAndBudgetFrequencyRows
            initialPayFrequency={initialPayFrequency}
            initialBudgetFrequency={initialBudgetFrequency}
          />
          {/* Quincena budgets only -- a monthly budget has no learned paydays (schedule null). */}
          {schedule && <PaydaysRow schedule={schedule} />}
        </div>
      </section>

      <section className="profile-group">
        <p className="profile-section-label profile-section-label--danger">{t.profile.dangerZone}</p>
        <div className="dashboard-section profile-card">
          <EraseCyclesButton />
          <DeleteAccountButton />
        </div>
      </section>

      <form action={signOutAction} className="profile-signout-footer">
        <button type="submit" className="button profile-signout-button">
          {t.profile.signOut}
        </button>
      </form>

      {process.env.NODE_ENV !== "production" && (
        <div className="dashboard-section">
          <h2>{t.profile.developerTools}</h2>
          <DevResetButton action={resetOnboardingAction} />
        </div>
      )}
    </div>
  );
}
