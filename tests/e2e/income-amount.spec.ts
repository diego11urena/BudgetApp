import { test, expect } from "@playwright/test";
import { signUpAndOnboard } from "./helpers";

test.describe("onboarding income amount", () => {
  test("explains cents-style typing and refuses a negative amount", async ({ page }) => {
    await signUpAndOnboard(page, { stopAt: "income" });
    const field = page.getByLabel(/Net pay per/);
    const error = page.locator("#income-amount-error");

    await expect(page.getByText("Type the cents too: 120000 is $1,200.00.")).toBeVisible();

    await field.click();
    await field.pressSequentially("-50");
    await expect(page.getByText("$0.50")).toHaveCount(0);
    await expect(error).toHaveText("Amounts can't be negative");
    await page.click('button:has-text("Continue")');
    await expect(page).toHaveURL(/onboarding\/income/);
    await expect(error).toHaveText("Amounts can't be negative");

    await field.click();
    await field.pressSequentially("120000");
    await expect(field).toHaveValue("1,200.00");
    await expect(error).toHaveCount(0);
    // $100 and up: no question, straight through.
    await page.click('button:has-text("Continue")');
    await page.waitForURL(/onboarding\/expenses/, { timeout: 60_000, waitUntil: "commit" });
  });

  test("under $100, Continue stops once to ask; 'Fix it' returns to the amount, and a new amount asks again", async ({ page }) => {
    await signUpAndOnboard(page, { stopAt: "income" });
    const field = page.getByLabel(/Net pay per/);
    const question = page.getByText(/Is \$[\d,.]+ right\?/);

    await field.click();
    await field.pressSequentially("1200");
    await expect(field).toHaveValue("12.00");
    // Not asked until Continue.
    await expect(question).toHaveCount(0);

    await page.click('button:has-text("Continue")');
    await expect(page.getByText("Is $12.00 right?")).toBeVisible();
    await expect(page).toHaveURL(/onboarding\/income/);

    await page.click('button:has-text("Fix it")');
    await expect(question).toHaveCount(0);
    await expect(field).toBeFocused();

    // A different amount resets the question: Continue asks again, with the new amount.
    await field.pressSequentially("5000");
    await expect(field).toHaveValue("50.00");
    await page.click('button:has-text("Continue")');
    await expect(page.getByText("Is $50.00 right?")).toBeVisible();

    await page.click('button:has-text("Yes, continue")');
    await page.waitForURL(/onboarding\/expenses/, { timeout: 60_000, waitUntil: "commit" });
  });
});
