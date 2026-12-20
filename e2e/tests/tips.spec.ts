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

const gotIt = (page: Page) => card(page).getByRole("button", { name: "Got it" }).click();

/** The tip card sits right next to `target` (just below or above it). */
async function expectBeside(page: Page, target: ReturnType<Page["locator"]>) {
  await expect(target).toHaveClass(/tip-target/);
  await expect.poll(async () => {
    const t = (await target.boundingBox())!;
    const c = (await card(page).boundingBox())!;
    return Math.min(Math.abs(c.y - (t.y + t.height)), Math.abs(t.y - (c.y + c.height)));
  }).toBeLessThan(20);
}

test.describe("Feature tips", () => {
  test("point at what's easy to miss, following what the user is doing", async ({ page, auth }) => {
    await newUser(page, auth);
    await page.goto("/new");
    await expect(card(page)).toContainText("Not just code");
    await expectBeside(page, page.getByRole("tablist", { name: "Kind of paste" }));
    await gotIt(page);
    await expect(card(page)).toBeHidden();

    // A page tip so soon after another waits, even when the context changes.
    await page.getByRole("tab", { name: "Markdown" }).click();
    await page.waitForTimeout(1500);
    await expect(card(page)).toBeHidden();

    // Switching kind after the gap brings up that kind's tip, next to its control.
    await skipGap(page);
    await page.getByRole("tab", { name: "Sheet" }).click();
    await expect(card(page)).toContainText("Formulas work");
    await expectBeside(page, page.locator(".sheet-bar-input"));

    // When its control goes away (another kind), the tip goes too.
    await page.getByRole("tab", { name: "Code" }).click();
    await expect(card(page)).toBeHidden();
    await expect(page.locator(".tip-target")).toHaveCount(0);
    await page.waitForTimeout(600);

    // That tip is used up; the next sheet visit shows the next sheet tip.
    await skipGap(page);
    await page.getByRole("tab", { name: "Sheet" }).click();
    await expect(card(page)).toContainText("Room to work");
    await expectBeside(page, page.locator(".fullscreen-toggle"));
  });

  test("on a paste, points at History", async ({ page, auth, paste }) => {
    const token = await newUser(page, auth);
    const slug = await paste.createViaApi(token, { title: "Tip paste", content: "hello" });
    await page.goto(`/docs/${slug}`);
    await expect(card(page)).toContainText("Nothing is lost");
    await expectBeside(page, page.getByRole("button", { name: "History" }));
  });

  test("an action tip shows straight away, even right after a page tip", async ({ page, auth }) => {
    await newUser(page, auth);
    await page.goto("/planner");
    await page.getByRole("textbox", { name: "New task" }).fill("Write the tips");
    await page.keyboard.press("Enter");
    await expect(card(page)).toContainText("Nothing gets lost");
  });

  test("can be turned off and back on from Settings", async ({ page, auth }) => {
    await newUser(page, auth);
    await page.goto("/new");
    await card(page).getByRole("button", { name: "Turn off tips" }).click();
    await expect(card(page)).toBeHidden();

    await skipGap(page);
    await page.goto("/library");
    await page.waitForTimeout(1500);
    await expect(card(page)).toBeHidden();

    await page.goto("/settings?section=appearance");
    const sw = page.getByRole("switch", { name: "Tips" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "Show all tips again" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "true");

    await page.goto("/new");
    await expect(card(page)).toContainText("Not just code");
  });

  test("on a phone, stays on screen and under the More menu", async ({ page, auth }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await newUser(page, auth);
    await page.goto("/new");
    await expect(card(page)).toBeVisible();
    await expectBeside(page, page.getByRole("tablist", { name: "Kind of paste" }));
    const tip = (await card(page).boundingBox())!;
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.width).toBeLessThanOrEqual(375);

    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "More pages" })).toBeVisible();
    const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".tip-card"),
      [tip.x + tip.width / 2, tip.y + tip.height / 2]);
    expect(onTop).toBe(false);
  });
});
