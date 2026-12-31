import { formatFriendlyDate } from "@/lib/format";
import { HeroCardActions } from "./HeroCardActions";
import { getRequestLocale } from "@/lib/i18n/locale";
import { getDictionary } from "@/lib/i18n/get-dictionary";

/**
 * Auto-detects a stale cycle by expected date (fix-list batch 11.5,
 * decision 2) -- getOrCreateDraftCycle keeps a cycle open indefinitely, so
 * without this, every number on Home quietly goes stale the moment the
 * quincena's calendar end passes and the user hasn't tapped "I just got
 * paid" yet (forgetting to is the app's single point of failure, per the
 * fix-list's own framing). Deliberately date-based, not Gmail-deposit-
 * based -- parsing bank-deposit emails to infer a real payday needs
 * fragile heuristics (recognizing the deposit as *the* paycheck, not just
 * any incoming transfer) that risk false positives; the calendar date is
 * already a reliable, zero-parsing signal computeQuincenaPace's own
 * "ended" phase already derives, just never surfaced this prominently
 * before (it used to be a single line of pace text below the hero number,
 * easy to miss, not a real notification).
 *
 * Always mounted by the caller regardless of isOverdue -- see
 * HeroCardActions' own showBanner doc comment for why gating this
 * component's mount on that condition (rather than just the trigger's
 * visibility) would wipe its in-flight confirm/closed-summary state the
 * instant justGotPaidAction succeeds.
 */
export async function PaydayOverdueBanner({
  expectedPayday,
  cycleStartDate,
  isOverdue,
}: {
  /** The learned payday; null when it's only estimated (no date is shown then). */
  expectedPayday: Date | null;
  cycleStartDate: string;
  isOverdue: boolean;
}) {
  const locale = await getRequestLocale();
  const t = getDictionary(locale).dashboard;
  return (
    <HeroCardActions
      variant="banner"
      showBanner={isOverdue}
      cycleStartDate={cycleStartDate}
      bannerLabel={
        expectedPayday ? t.paydayExpected(formatFriendlyDate(expectedPayday, locale)) : t.paydayExpectedApprox
      }
    />
  );
}
