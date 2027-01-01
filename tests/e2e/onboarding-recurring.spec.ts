import { test, expect } from "@playwright/test";
import { signUpAndOnboard } from "./helpers";

test.describe("onboarding recurring step", () => {
  test("starts with no bills: the example is only a hint, and continuing saves nothing", async ({ page }) => {
    await signUpAndOnboard(page, { stopAt: "expenses" });

    await expect(page.locator(".expenses-step-row")).toHaveCount(0);
    await expect(page.getByText("For example: Rent, $450, day 1")).toBeVisible();

    await page.click('button:has-text("Continue")');
    await page.waitForURL(/onboarding\/goal/, { timeout: 60_000, waitUntil: "commit" });
    await page.click('button:has-text("Skip for now")');
    await page.waitForURL(/dashboard/, { timeout: 60_000, waitUntil: "commit" });

    await page.goto("/plan");
    await expect(page.locator(".recurring-expense-row-name")).toHaveCount(0);
    await expect(page.getByText("Rent", { exact: true })).toHaveCount(0);
  });
});
