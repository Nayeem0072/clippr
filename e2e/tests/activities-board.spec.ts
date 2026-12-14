import { test, expect, uid } from "../fixtures";

const API = "http://localhost:5173/api";

test.describe("Activities board", () => {
  test("switches between the list and the board, keeps the choice in the URL, and shows a preview", async ({ page, auth }) => {
    const id = uid();
    const handle = `ab-${id}`.slice(0, 32);
    const token = await auth.createAndLogin({ handle, email: `ab-${id}@example.com`, password: "password123", displayName: "Board" });
    for (const [title, content] of [[`Deploy notes ${id}`, "first line of the notes\nsecond line"], [`Ideas ${id}`, "just one idea"]]) {
      const r = await page.request.post(`${API}/documents`, {
        headers: { authorization: `Bearer ${token}` },
        data: { title, content, language: "markdown", privacy: "private" },
      });
      expect(r.status()).toBe(201);
    }

    await page.goto(`/${handle}`);
    await expect(page.locator(".paste-row", { hasText: `Deploy notes ${id}` })).toBeVisible();
    const toggle = page.getByRole("switch", { name: "Board view" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await toggle.click();
    await expect(page).toHaveURL(/layout=board/);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    const tile = page.locator(".focus-tile", { hasText: `Deploy notes ${id}` });
    await expect(tile).toBeVisible();
    await expect(tile).toContainText("first line of the notes");
    await expect(page.locator(".focus-tile")).toHaveCount(2);
    await expect(page.locator(".paste-row")).toHaveCount(0);

    await page.reload();
    await expect(page.locator(".focus-tile", { hasText: `Ideas ${id}` })).toBeVisible();

    await tile.click();
    await expect(page).toHaveURL(/\/docs\//);
    await page.goBack();

    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page).not.toHaveURL(/layout=board/);
    await expect(page.locator(".paste-row", { hasText: `Ideas ${id}` })).toBeVisible();
  });
});
