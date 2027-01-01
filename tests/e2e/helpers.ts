import { execFileSync } from "child_process";
import path from "path";
import type { Locator, Page } from "@playwright/test";

/**
 * Signs up a brand-new user (unique email so parallel test runs never
 * collide) and clicks through onboarding with minimal input, landing on
 * Dashboard. Every spec in this suite starts from here rather than sharing
 * a seeded fixture user — an assertion failing in one test can never be
 * caused by state a different test left behind.
 *
 * waitUntil: "commit" throughout (not the default "load") — Turbopack's
 * first-time compile of a route can take several seconds locally, well
 * past when the navigation itself has already committed and the page is
 * interactive; waiting for full "load" flakes on exactly that gap.
 */
export async function signUpAndOnboard(
  page: Page,
  opts: {
    netQuincenaAmount?: string;
    /** Defaults to QUINCENAL (every existing spec's own assumption) -- MONTHLY picks the onboarding income step's "Monthly" budget-cadence option before submitting, so the resulting account budgets in calendar months instead of quincenas. */
    budgetFrequency?: "QUINCENAL" | "MONTHLY";
    /**
     * Defaults to SEMIMONTHLY (every existing spec's own assumption --
     * "twice a month," the picker's default). MONTHLY picks "Once a
     * month" -- which forces a monthly budget and hides the
     * budget-frequency picker, so passing payFrequency: "MONTHLY" with budgetFrequency:
     * "QUINCENAL" (or omitted) still lands on a MONTHLY-budget account --
     * there's no way to onboard Monthly pay + Quincenal budget, by design.
     */
    payFrequency?: "MONTHLY" | "SEMIMONTHLY";
  } = {},
): Promise<{ email: string }> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const payFrequency = opts.payFrequency ?? "SEMIMONTHLY";
  const budgetFrequency = payFrequency === "MONTHLY" ? "MONTHLY" : (opts.budgetFrequency ?? "QUINCENAL");

  // The app defaults anonymous visitors AND brand-new signups to Spanish
  // (built for the Panama market -- see lib/i18n/locale.ts's
  // DEFAULT_LOCALE) unless a balboa-locale cookie already says otherwise.
  // Every selector in this suite matches English copy, so pre-seed the
  // cookie before the very first navigation -- signupAction reads it and
  // carries it onto the new account, same as a real visitor who'd already
  // switched language before signing up. url (not domain/path separately)
  // needed here since no navigation has happened yet for the context to
  // infer a domain from.
  const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([{ name: "balboa-locale", value: "en", url: baseURL }]);

  await signInAs(page, email);
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForURL(/onboarding\/income/, { timeout: 60_000, waitUntil: "commit" });

  // Pay frequency is asked first (its own picker), and choosing Monthly
  // pay force-selects Monthly budget frequency on its own -- clicking
  // the budget picker's own "Monthly" button afterward isn't possible
  // (the picker is hidden once pay frequency is MONTHLY). Both
  // pickers have a "Monthly" button, so each click is scoped to its group.
  if (payFrequency === "MONTHLY") {
    await page.getByRole("group", { name: "How often do you get paid?" }).getByRole("button", { name: "Monthly" }).click();
  } else if (budgetFrequency === "MONTHLY") {
    await page.getByRole("group", { name: "How do you want to budget?" }).getByRole("button", { name: "Monthly" }).click();
  }
  // The amount field's own label is cadence-aware ("Net pay per quincena
  // (USD)" vs "Net pay per month (USD)") -- matching on the leading "Net
  // pay per" fragment keeps this helper working for either cadence
  // without needing to know which one was just picked above.
  await fillAmount(page.getByLabel(/Net pay per/), opts.netQuincenaAmount ?? "1000");
  await page.click('button[type="submit"]');
  await page.waitForURL(/onboarding\/expenses/, { timeout: 60_000, waitUntil: "commit" });

  // RecurringExpensesStepForm seeds one example row ("Rent · $450.00 ·
  // due day 1") -- removed here so this default flow still lands on a
  // clean, recurring-expense-free account, matching what every other spec
  // in this suite (not specifically testing recurring expenses) already
  // assumes.
  await page.click(".expenses-step-row-remove");
  await page.click('button:has-text("Continue")');
  await page.waitForURL(/onboarding\/goal/, { timeout: 60_000, waitUntil: "commit" });

  await page.click('button:has-text("Skip for now")');
  await page.waitForURL(/dashboard/, { timeout: 60_000, waitUntil: "commit" });

  return { email };
}

/**
 * Signs in (creating the account on first use) through the test-only "e2e"
 * provider in lib/auth.ts -- the real login is Google, whose consent screen
 * a test can't drive. page.request shares the browser context's cookies,
 * so the session cookie it gets back is the page's too.
 */
export async function signInAs(page: Page, email: string): Promise<void> {
  const { csrfToken } = await (await page.request.get("/api/auth/csrf")).json();
  await page.request.post("/api/auth/callback/e2e", { form: { csrfToken, email } });
}

/** Opens the bottom-nav "+" and picks one of the three quick-add types. */
export async function openQuickAdd(
  page: Page,
  type: "Expense" | "Income" | "Savings",
): Promise<void> {
  await page.locator(".bottom-nav-fab").click();
  await page.getByLabel("Amount (USD)").waitFor();
  // The FAB always opens straight into EXPENSE -- switch via the sheet's
  // own segmented type toggle for the other two.
  if (type !== "Expense") {
    const label = type === "Income" ? "Extra income" : "Savings";
    await page.locator(".type-toggle-btn", { hasText: label }).click();
  }
}

/**
 * Expands QuickAddSheet's "More details" disclosure (date, note, the
 * recurring-expense toggle) -- collapsed by default on create (amount, merchant,
 * category, and payment method alone cover most entries), already
 * expanded when editing an existing transaction. Safe to call either
 * way: a no-op if the fields are already visible.
 */
export async function openMoreDetails(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "More details" });
  if (await toggle.count()) {
    await toggle.click();
  }
}

/**
 * Fills any CurrencyInput-backed money field with a plain dollar amount --
 * "50", "1000", "24.50" all mean exactly that many dollars. CurrencyInput
 * treats the last two digits of whatever's typed as cents (see
 * app/(app)/_components/CurrencyInput.tsx), so filling the dollar string
 * directly would misfire for anything without an explicit ".XX" (a bare
 * "50" would land as $0.50, not $50.00) -- converting to a plain cents
 * digit string first sidesteps the whole implicit-decimal encoding,
 * working the same regardless of how the caller wrote the amount.
 *
 * Types digit-by-digit via pressSequentially, not .fill() -- .fill() sets
 * the whole value in one native-value-setter + single input-event shot,
 * which CurrencyInput's own re-formatting on every keystroke (inserting
 * commas, re-pinning the caret) fights: Playwright's fill() ends up
 * retrying against a value that keeps changing shape underneath it and
 * never resolves. Typing one key at a time is also just the correct way
 * to drive this specific widget -- it's built to be typed into, not
 * pasted into. click() first so the field's own onFocus (select-all)
 * clears any pre-filled value before the new digits replace it.
 *
 * A small delay between keystrokes: at the default zero delay, a second
 * fill on the same field within one test (a real scenario here -- several
 * specs log two transactions in a row) can land on a scrambled value even
 * though the exact text handed to pressSequentially is correct -- verified
 * by comparing two CI runs that swapped CurrencyInput's own caret-fixing
 * strategy (a synchronous DOM write vs. a useEffect) and got the identical
 * wrong number either way, which rules out the component's own code and
 * points at Chromium's own key-dispatch pipeline needing a moment to
 * settle between characters when the field re-formats on every keystroke.
 */
export async function fillAmount(locator: Locator, dollars: string): Promise<void> {
  const cents = Math.round(Number(dollars) * 100);
  await locator.click();
  await locator.pressSequentially(String(cents), { delay: 30 });
}

/**
 * Fills a "Category" field (QuickAddSheet or CategoryNameInput) — a plain
 * text input when there are no categories yet; otherwise selects an existing category by
 * its exact name from the native <select>, or picks "+ New category…"
 * (revealing a free-text input) and types a brand-new one. An exact-string
 * check against the dropdown's own option labels, not a fuzzy one: typing
 * a different casing of a category that already exists (e.g. "rent" when
 * "Rent" is already a real option) deliberately falls through to the
 * free-text path too, since that's exactly how a categories.spec.ts test
 * exercises the server's own case-insensitive dedup on submit.
 */
export async function fillCategory(page: Page, name: string, label = "Category"): Promise<void> {
  const select = page.getByLabel(label, { exact: true });
  if ((await select.evaluate((el) => el.tagName)) === "INPUT") {
    await select.fill(name);
    return;
  }
  const optionLabels = await select.locator("option").allTextContents();
  if (optionLabels.includes(name)) {
    await select.selectOption({ label: name });
    return;
  }
  await select.selectOption({ label: "+ New category…" });
  await page.fill('input[placeholder="New category name"]', name);
}

/**
 * Finishes a close-cycle flow, from just after the confirm ("Yes, I got
 * paid" / "Close this month") back to Home.
 *
 * The redesign replaced the old CycleClosedCard overlay -- a modal on top
 * of Home, dismissed with "Continue" -- with a real Summary page at
 * /dashboard/summary/{closedCycleId}, whose primary CTA is what returns to
 * Home. Every spec that closes a cycle in passing goes through here rather
 * than repeating the two navigations itself.
 */
export async function dismissCycleSummary(page: Page): Promise<void> {
  await page.waitForURL(/\/dashboard\/summary\/[a-z0-9]+/, { timeout: 60_000, waitUntil: "commit" });
  await page.click(".summary-cta-primary");
  // Not /\/dashboard/ -- that matches the summary URL we're leaving.
  await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 60_000, waitUntil: "commit" });
}

/** Seeds data with no quick UI path (dated charges, Gmail imports, past cycles) -- see seed.ts for the payload. */
export function seed(payload: Record<string, unknown> & { email: string }): void {
  execFileSync("npx", ["tsx", path.join(__dirname, "seed.ts"), JSON.stringify(payload)], {
    cwd: path.join(__dirname, "..", ".."),
    stdio: "inherit",
  });
}

/** Panama's calendar date n days ago, "YYYY-MM-DD" -- the app's "today" is Panama's, not UTC's. */
export function panamaDaysAgoISO(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

/**
 * Moves the open cycle's start back n days through Home's "Edit" sheet --
 * for specs that need spending dated before today's "I just got paid"
 * (anything dated on or after the pay date moves into the new cycle).
 */
export async function startCycleDaysAgo(page: Page, n: number): Promise<void> {
  await page.goto("/dashboard");
  await page.click("text=Edit");
  const field = page.getByLabel("Pay date");
  await field.waitFor();
  await field.fill(panamaDaysAgoISO(n));
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector(".sheet-backdrop", { state: "detached" });
  await page.goto("/dashboard");
}

/** Sets QuickAddSheet's date to yesterday (Panama) -- before a same-day "I just got paid". */
export async function dateYesterday(page: Page): Promise<void> {
  await openMoreDetails(page);
  await page.getByLabel("Date").fill(panamaDaysAgoISO(1));
}
