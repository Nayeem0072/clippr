import { test, expect, uid } from "../fixtures";

const API = "http://localhost:5173/api";

async function makePaste(page: import("@playwright/test").Page, token: string, data: Record<string, unknown>) {
  const r = await page.request.post(`${API}/documents`, { headers: { authorization: `Bearer ${token}` }, data: { privacy: "public", ...data } });
  expect(r.status()).toBe(201);
  return ((await r.json()) as { slug: string }).slug;
}

test.describe("Profile page", () => {
  test("owner pins a paste; a visitor sees it first, filters by kind and searches", async ({ page, auth }) => {
    const id = uid();
    const ownerHandle = `pf-${id}`.slice(0, 32);
    const owner = await auth.createAndLogin({ handle: ownerHandle, email: `pf-${id}@example.com`, password: "password123", displayName: "Maya" });
    await makePaste(page, owner, { title: `Runbook ${id}`, content: "# Restore", language: "markdown" });
    await makePaste(page, owner, { title: `Compose ${id}`, content: "services: db", language: "yaml" });
    await makePaste(page, owner, { title: `Secret ${id}`, content: "x", privacy: "private" });

    await page.goto(`/${ownerHandle}`);
    await page.getByRole("link", { name: "View public profile" }).click();
    await expect(page).toHaveURL(new RegExp(`/${ownerHandle}\\?view=profile`));
    const runbookRow = page.locator(".profile-row", { hasText: `Runbook ${id}` });
    await expect(runbookRow).toBeVisible();
    await expect(page.getByText("This is your public profile")).toHaveCount(0);
    await expect(page.getByText(`Secret ${id}`)).toHaveCount(0);

    await runbookRow.getByRole("button", { name: "Pin" }).click();
    const pins = page.locator(".profile-pins");
    await expect(pins).toContainText(`Runbook ${id}`);
    await expect(page.getByRole("heading", { name: /Pinned/ })).toContainText("1 of 6");

    await page.locator(".profile-row", { hasText: `Compose ${id}` }).getByRole("button", { name: "Pin" }).click();
    const pinTitles = pins.locator(".profile-pin-title");
    await expect(pinTitles).toHaveText([`Runbook ${id}`, `Compose ${id}`]);
    await pins.getByRole("button", { name: `Move Compose ${id} earlier` }).click();
    await expect(pinTitles).toHaveText([`Compose ${id}`, `Runbook ${id}`]);
    await page.reload();
    await expect(pinTitles).toHaveText([`Compose ${id}`, `Runbook ${id}`]);
    await pins.locator(".profile-pin", { hasText: `Compose ${id}` }).getByRole("button", { name: "Unpin" }).click();
    await expect(pinTitles).toHaveText([`Runbook ${id}`]);
    await expect(page.getByRole("heading", { name: /Pinned/ })).toContainText("1 of 6");

    const visitorHandle = `pv-${id}`.slice(0, 32);
    const visitor = await auth.signupViaApi({ handle: visitorHandle, email: `pv-${id}@example.com`, password: "password123", displayName: "V" });
    await auth.setToken(visitor);
    await page.goto(`/${ownerHandle}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maya");
    await expect(pins).toContainText(`Runbook ${id}`);
    await expect(page.getByRole("button", { name: "Pin" })).toHaveCount(0);

    const list = page.locator(".profile-list");
    await page.locator(".profile-kinds").getByRole("button", { name: /Code/ }).click();
    await expect(page).toHaveURL(/kind=code/);
    await expect(list).toContainText(`Compose ${id}`);
    await expect(list).not.toContainText(`Runbook ${id}`);
    await expect(pins).toContainText(`Runbook ${id}`);

    await page.locator(".profile-kinds").getByRole("button", { name: /Code/ }).click();
    await page.getByRole("textbox", { name: /Search Maya's pastes/ }).fill("Runbook");
    await expect(list).toContainText(`Runbook ${id}`);
    await expect(list).not.toContainText(`Compose ${id}`);

    await page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, `/${visitorHandle}?view=profile`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("V");
    await expect(page.getByRole("textbox", { name: /Search V's pastes/ })).toHaveValue("");
  });

  test("a profile with a blank display name shows the handle", async ({ page, auth }) => {
    const id = uid();
    const handle = `pb-${id}`.slice(0, 32);
    const token = await auth.createAndLogin({ handle, email: `pb-${id}@example.com`, password: "password123", displayName: "Blank" });
    const r = await page.request.patch(`${API}/users/me`, { headers: { authorization: `Bearer ${token}` }, data: { display_name: "" } });
    expect(r.ok()).toBe(true);
    await page.goto(`/${handle}?view=profile`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(handle);
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 375, height: 760 } });
    test("sidebar folds into a header, kinds become chips, no sideways scroll", async ({ page, auth }) => {
      const id = uid();
      const handle = `pm-${id}`.slice(0, 32);
      const token = await auth.createAndLogin({ handle, email: `pm-${id}@example.com`, password: "password123", displayName: "Phone" });
      await makePaste(page, token, { title: `Notes ${id}`, content: "# hi", language: "markdown" });
      await page.goto(`/${handle}?view=profile`);
      await expect(page.locator(".profile-kinds")).toBeHidden();
      const chips = page.locator(".profile-kind-chips");
      await expect(chips).toBeVisible();
      await chips.getByRole("button", { name: /Markdown/ }).click();
      await expect(page).toHaveURL(/kind=markdown/);
      await expect(page.locator(".profile-list")).toContainText(`Notes ${id}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
});
