import { test, expect, type Page } from "@playwright/test";
import { signUpAndOnboard, dismissCycleSummary, openQuickAdd, fillAmount, fillCategory } from "./helpers";

/** Panama's calendar date n days ago -- the app's "today" is Panama's, not UTC's. */
function daysAgoISO(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

async function editPayDate(page: Page, daysAgo: number) {
  await page.goto("/dashboard");
  await page.click("text=Edit");
  const field = page.getByLabel("Pay date");
  await field.waitFor();
  await field.fill(daysAgoISO(daysAgo));
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector(".sheet-backdrop", { state: "detached" });
  await page.goto("/dashboard");
}

test("a late 'I just got paid' with the real pay date says what moves, then moves it to the new cycle", async ({ page }) => {
  await signUpAndOnboard(page, { netQuincenaAmount: "1000" });
  await editPayDate(page, 20);

  // Logged today -- after the real payday picked below.
  await openQuickAdd(page, "Expense");
  await fillAmount(page.getByLabel("Amount (USD)"), "30.00");
  await fillCategory(page, "Groceries");
  await page.click('button:has-text("Log it")');
  await expect(page.locator(".transaction-row", { hasText: "Groceries" })).toBeVisible();

  await page.click('button:has-text("I just got paid")');
  const note = page.getByRole("status").filter({ hasText: /will move to your new/ });
  // Today is the default pay date, and today's purchase is on it.
  await expect(note).toHaveText("1 transaction from that day on will move to your new paycheck.");
  await page.getByLabel("When did you get paid?").fill(daysAgoISO(3));
  await expect(note).toHaveText("1 transaction from that day on will move to your new paycheck.");
  await page.click('button:has-text("Yes, I got paid")');
  await dismissCycleSummary(page);

  // It's in the new cycle, where its date belongs.
  await page.goto("/dashboard");
  await expect(page.locator(".transaction-row", { hasText: "Groceries" })).toBeVisible();
});
