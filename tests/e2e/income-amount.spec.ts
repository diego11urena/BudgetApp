import { test, expect } from "@playwright/test";
import { signUpAndOnboard } from "./helpers";

test.describe("onboarding income amount", () => {
  test("explains cents-style typing, double-checks a small amount and refuses a negative one", async ({ page }) => {
    await signUpAndOnboard(page, { stopAt: "income" });
    const field = page.getByLabel(/Net pay per/);

    await expect(page.getByText("Type the cents too: 120000 is $1,200.00.")).toBeVisible();

    await field.click();
    await field.pressSequentially("1200");
    await expect(field).toHaveValue("12.00");
    await expect(page.getByText("Is $12.00 right?")).toBeVisible();

    await field.click();
    await field.pressSequentially("-50");
    await expect(page.getByText("$0.50")).toHaveCount(0);
    await expect(page.locator("#income-amount-error")).toHaveText("Amounts can't be negative");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/onboarding\/income/);
    await expect(page.locator("#income-amount-error")).toHaveText("Amounts can't be negative");

    await field.click();
    await field.pressSequentially("120000");
    await expect(field).toHaveValue("1,200.00");
    await expect(page.getByText(/Is \$.* right\?/)).toHaveCount(0);
    await expect(page.locator("#income-amount-error")).toHaveCount(0);
    await page.click('button[type="submit"]');
    await page.waitForURL(/onboarding\/expenses/, { timeout: 60_000, waitUntil: "commit" });
  });
});
