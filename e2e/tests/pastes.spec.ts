import { test, expect, uid } from "../fixtures";

test.describe("Pastes", () => {
  test("create public paste via UI shows title and content", async ({ auth, paste, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    await auth.createAndLogin(user);

    const slug = await paste.createViaUI({
      title: `Paste ${id}`,
      content: `Hello from ${id}`,
    });

    expect(page.url()).toContain(`/docs/${slug}`);
    await expect(page.locator("h1")).toContainText(`Paste ${id}`);
    await expect(page.locator("pre").first()).toContainText(`Hello from ${id}`);
  });

  test("view public paste without login loads page", async ({ paste, auth, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    const token = await auth.signupViaApi(user);
    const slug = await paste.createViaApi(token, { content: `Public content ${id}` });

    // Clear auth (both localStorage and cookies)
    await page.context().clearCookies();
    await page.goto("/");
    await page.evaluate(() => localStorage.removeItem("auth_token"));
    await page.goto(`/docs/${slug}`);

    // Should not redirect to login
    expect(page.url()).toContain(`/docs/${slug}`);
    await expect(page.locator("h1")).toBeVisible({ timeout: 8000 });
  });

  test("edit paste updates content", async ({ auth, paste, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    const token = await auth.createAndLogin(user);
    const slug = await paste.createViaApi(token, {
      title: `Edit Test ${id}`,
      content: "original content",
    });

    await page.goto(`/docs/${slug}/edit`);
    await page.waitForURL(/\/edit/, { timeout: 10000 });

    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText("updated content");

    await page.getByRole("button", { name: /^Save( changes)?$/i }).click();
    await page.waitForURL(/\/docs\//, { timeout: 10000 });

    // Updated content should be displayed in the code viewer
    await expect(page.locator("pre").first()).toContainText("updated content", { timeout: 5000 });
  });

  test("non-owner cannot see Edit or Delete buttons", async ({ auth, paste, page }) => {
    const id = uid();
    const owner = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Owner",
    };
    const viewer = {
      handle: `v${id}`,
      email: `v${id}@test.pp`,
      password: "testpassword1",
      displayName: "Viewer",
    };

    const ownerToken = await auth.signupViaApi(owner);
    const slug = await paste.createViaApi(ownerToken, { content: `Non-owner test ${id}` });

    await auth.createAndLogin(viewer);

    await page.goto(`/docs/${slug}`);
    await expect(page.locator("h1")).toBeVisible({ timeout: 8000 });

    // Edit and Delete buttons should not be present
    await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  });

  test("delete paste navigates away and shows 404 on re-visit", async ({ auth, paste, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    const token = await auth.createAndLogin(user);
    const slug = await paste.createViaApi(token, { content: `To be deleted ${id}` });

    await page.goto(`/docs/${slug}`);
    await expect(page.locator("h1")).toBeVisible({ timeout: 8000 });

    // Open delete modal and confirm
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).last().click();

    // Should navigate away
    await page.waitForURL(new RegExp(`/${user.handle}`), { timeout: 10000 });
    expect(page.url()).not.toContain(`/docs/${slug}`);

    // Re-visiting the slug shows 404
    await page.goto(`/docs/${slug}`);
    await expect(page.locator("text=404")).toBeVisible({ timeout: 8000 });
  });

  test("owner's action dock: labelled icon buttons, Save toggles, Edit opens the editor", async ({ auth, paste, page }) => {
    const id = uid();
    const token = await auth.createAndLogin({
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Dock User",
    });
    const slug = await paste.createViaApi(token, { content: `Dock test ${id}` });

    await page.goto(`/docs/${slug}`);
    const dock = page.getByRole("toolbar", { name: "Paste actions" });
    await expect(dock).toBeVisible({ timeout: 8000 });
    for (const name of ["Copy link", "Copy content", "Send", "Save", "Pin to Focus", "History", "Add to collection", "Delete"]) {
      await expect(dock.getByRole("button", { name, exact: true })).toBeVisible();
    }

    await dock.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dock.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("link", { name: "Edit" }).click();
    await page.waitForURL(new RegExp(`/docs/${slug}/edit`), { timeout: 10000 });
  });

  test("private paste shows error for non-owner", async ({ auth, paste, page }) => {
    const id = uid();
    const owner = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Owner",
    };
    const other = {
      handle: `o${id}`,
      email: `o${id}@test.pp`,
      password: "testpassword1",
      displayName: "Other",
    };

    const ownerToken = await auth.signupViaApi(owner);
    const slug = await paste.createViaApi(ownerToken, {
      content: `Private content ${id}`,
      privacy: "private",
    });

    await auth.createAndLogin(other);
    await page.goto(`/docs/${slug}`);

    // Should show an error state (404 is always shown in error view)
    await expect(page.locator("text=404")).toBeVisible({ timeout: 8000 });
  });

  test("private paste has no Send button in the owner's dock", async ({ auth, paste, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    const token = await auth.createAndLogin(user);
    const slug = await paste.createViaApi(token, {
      content: `Private share test ${id}`,
      privacy: "private",
    });

    await page.goto(`/docs/${slug}`);
    const dock = page.getByRole("toolbar", { name: "Paste actions" });
    await expect(dock.getByRole("button", { name: "Delete", exact: true })).toBeVisible({ timeout: 8000 });
    await expect(dock.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  });

  test("empty content disables Save button on /new", async ({ auth, page }) => {
    const id = uid();
    const user = {
      handle: `u${id}`,
      email: `u${id}@test.pp`,
      password: "testpassword1",
      displayName: "Test User",
    };
    await auth.createAndLogin(user);

    await page.goto("/new");
    await page.waitForURL("**/new", { timeout: 10000 });

    await expect(page.locator("button").filter({ hasText: "Save Paste" })).toBeDisabled();
  });
});
