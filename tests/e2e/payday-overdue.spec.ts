import { test, expect, type Page } from "@playwright/test";
import { signUpAndOnboard, dismissCycleSummary } from "./helpers";

/** Panama's calendar date n days ago -- the app's "today" is Panama's, not UTC's. */
function daysAgoISO(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

/** Moves the open cycle's start back via the real "Edit pay info" flow -- the server's clock can't be advanced mid-test. */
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

test.describe("payday-overdue banner", () => {
  test("never on a first cycle; shows once the expected payday has passed, and disappears once paid", async ({
    page,
  }) => {
    await signUpAndOnboard(page, { netQuincenaAmount: "1000" });
    const banner = page.getByRole("button", { name: /did you get paid/i });

    // First cycle, no "I just got paid" yet: no payday to expect, just a day count.
    await editPayDate(page, 40);
    await expect(page.locator(".hero-elapsed-label")).toHaveText("Day 41");
    await expect(banner).toHaveCount(0);
    // No exact payday, so no cycle length anywhere: "Day 41", never "Day 41 of 15".
    await page.goto("/transactions/breakdown");
    await expect(page.locator(".breakdown-header-subline")).toHaveText(/· Day 41$/);
    await expect(page.locator(".breakdown-banner")).toContainText("Day 41 ·");
    await page.goto("/dashboard");

    // One tap: the next payday is estimated ~15 days out. Moving that cycle
    // back 20 days puts the estimate in the past.
    await page.click('button:has-text("I just got paid")');
    await page.click('button:has-text("Yes, I got paid")');
    await dismissCycleSummary(page);
    await editPayDate(page, 20);
    await expect(banner).toBeVisible();
    // Only estimated -- no date is stated.
    await expect(banner).toHaveText(/about payday/i);

    // The banner opens the same confirm flow "I just got paid" does; it never closes the cycle by itself.
    await banner.click();
    await page.waitForSelector('button:has-text("Yes, I got paid")');
    await page.click('button:has-text("Yes, I got paid")');
    await dismissCycleSummary(page);

    // The new cycle starts today -- nowhere near overdue anymore.
    await expect(banner).toHaveCount(0);
  });
});
