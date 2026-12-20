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

  test("after creating a group, points at Invites", async ({ page, auth }) => {
    await newUser(page, auth);
    const id = uid();
    await page.goto("/groups/new");
    await page.locator("#group-name").fill(`Tips ${id}`);
    await page.locator("#slug").fill(`tips-${id}`);
    await page.locator("button").filter({ hasText: "Create Group" }).click();
    await page.waitForURL(/\/groups\/tips-/);
    await expect(card(page)).toContainText("Bring people in");
    await expectBeside(page, page.locator('a[href$="/invites"]').first());
  });

  test("after a comment on a paste you can edit, suggests @claude", async ({ page, auth, paste }) => {
    const token = await newUser(page, auth);
    const slug = await paste.createViaApi(token, { title: "Comment tip", content: "hello" });
    await page.goto(`/docs/${slug}`);
    await expect(card(page)).toContainText("Nothing is lost");
    await gotIt(page);
    await page.getByRole("textbox", { name: /Add a comment/ }).fill("Looks good");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(card(page)).toContainText("Ask Claude in a comment");
  });

  test("on Activities and Mux, points at Board view and the split buttons", async ({ page, auth }) => {
    await newUser(page, auth);
    const handle = await page.evaluate(async () => {
      const r = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${localStorage.getItem("auth_token")}` } });
      return (await r.json()).user.handle as string;
    });
    await page.goto(`/${handle}`);
    await expect(card(page)).toContainText("See it as a board");
    await expectBeside(page, page.getByRole("switch", { name: "Board view" }));
    await gotIt(page);

    await skipGap(page);
    await page.goto("/mux");
    await expect(card(page)).toContainText("Side by side");
    await expectBeside(page, page.locator(".mux-toolbar").getByRole("button", { name: "Split left" }));
  });

  test("the privacy tip names Make these my defaults", async ({ page, auth }) => {
    await newUser(page, auth);
    await page.goto("/new");
    await gotIt(page);
    await skipGap(page);
    await page.reload();
    await expect(card(page)).toContainText("Make these my defaults");
    await expectBeside(page, page.getByLabel("Who can see it"));
  });

  for (const connected of [false, true]) {
    test(`Connect Claude tip ${connected ? "stays hidden once Claude is connected" : "shows until Claude is connected"}`, async ({ page, auth }) => {
      const token = await newUser(page, auth);
      if (connected) {
        const r = await page.request.post("http://localhost:5173/api/tokens", {
          headers: { Authorization: `Bearer ${token}` },
          data: { name: "Claude" },
        });
        expect(r.ok()).toBe(true);
      }
      await page.evaluate(() => localStorage.setItem("clippr-tips", JSON.stringify({ seen: ["library-shared", "doc-history"] })));
      await page.goto("/library");
      if (connected) {
        await page.waitForTimeout(1500);
        await expect(card(page)).toBeHidden();
      } else {
        await expect(card(page)).toContainText("Connect Claude");
      }
    });
  }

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
