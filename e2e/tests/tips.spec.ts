import { test, expect, uid } from "../fixtures";
import type { Page } from "@playwright/test";
import type { AuthHelper } from "../helpers/auth";

async function newUser(page: Page, auth: AuthHelper) {
  const id = uid();
  const token = await auth.signupViaApi({
    handle: `tip-${id}`.slice(0, 32),
    email: `tip-${id}@example.com`,
    password: "password123",
    displayName: "Tip tester",
  });
  await auth.setToken(token, { tips: true });
  return token;
}

const card = (page: Page) => page.getByRole("status", { name: "Tip" });

/** Pretends the last tip was shown long ago, so the next page tip may show. */
const skipGap = (page: Page) =>
  page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("clippr-tips") ?? "{}");
    localStorage.setItem("clippr-tips", JSON.stringify({ ...s, last: 0 }));
  });

test.describe("Feature tips", () => {
  test("introduces features one at a time as the user goes", async ({ page, auth, paste }) => {
    await newUser(page, auth);
    await page.goto("/new");
    await expect(card(page)).toContainText("Pick what you're making");
    await card(page).getByRole("button", { name: "Got it" }).click();
    await expect(card(page)).toBeHidden();

    // Saving a paste is an action: its tip shows straight away and follows the user to the paste.
    await paste.createViaUI({ title: "Tip paste", content: "hello" });
    await expect(card(page)).toContainText("Your paste is saved");
    await card(page).getByRole("button", { name: "Got it" }).click();

    // A page tip so soon after another waits.
    await page.goto("/library");
    await page.waitForTimeout(1500);
    await expect(card(page)).toBeHidden();

    await skipGap(page);
    await page.goto("/library");
    await expect(card(page)).toContainText("Everything in one place");

    // Leaving the page hides its tip, and it doesn't come back.
    await page.getByRole("link", { name: "Collections" }).first().click();
    await expect(page).toHaveURL(/\/collections/);
    await expect(card(page)).toBeHidden();
    await skipGap(page);
    await page.goto("/library");
    await page.waitForTimeout(1500);
    await expect(card(page)).toBeHidden();
  });

  test("can be turned off and back on from Settings", async ({ page, auth }) => {
    await newUser(page, auth);
    await page.goto("/new");
    await card(page).getByRole("button", { name: "Turn off tips" }).click();
    await expect(card(page)).toBeHidden();

    await page.goto("/library");
    await page.waitForTimeout(1500);
    await expect(card(page)).toBeHidden();

    await page.goto("/settings?section=appearance");
    const sw = page.getByRole("switch", { name: "Tips" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "Show all tips again" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "true");

    await page.goto("/new");
    await expect(card(page)).toContainText("Pick what you're making");
  });

  test("fits above the bottom nav on a phone", async ({ page, auth }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await newUser(page, auth);
    await page.goto("/new");
    await expect(card(page)).toBeVisible();
    const tip = (await card(page).boundingBox())!;
    const nav = (await page.locator(".mobile-nav").first().boundingBox())!;
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.width).toBeLessThanOrEqual(375);
    expect(tip.y + tip.height).toBeLessThanOrEqual(nav.y);

    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "More pages" })).toBeVisible();
    const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".tip-card"),
      [tip.x + tip.width / 2, tip.y + tip.height / 2]);
    expect(onTop).toBe(false);
  });
});
