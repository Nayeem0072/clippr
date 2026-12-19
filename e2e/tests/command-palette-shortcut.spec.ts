import { test, expect, uid } from "../fixtures";

test("Mod-K in a Markdown editor makes a link instead of opening the command palette", async ({ page, auth }) => {
  const id = uid();
  await auth.createAndLogin({
    handle: `ck-${id}`.slice(0, 32), email: `ck-${id}@example.com`, password: "password123", displayName: "CK",
  });
  await page.goto("/new");
  const palette = page.getByPlaceholder("Search commands...");

  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);

  await page.getByRole("tab", { name: "Markdown" }).click();
  await page.locator(".md-editor .cm-content").click();
  await page.keyboard.insertText("docs");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".md-editor .cm-content")).toContainText("[docs](");
  await expect(palette).toHaveCount(0);

  await page.getByRole("group", { name: "Editing mode" }).getByRole("button", { name: "Block" }).click();
  await page.getByRole("button", { name: /Edit block 1/ }).click();
  const block = page.getByRole("textbox", { name: "Block 1, Markdown" });
  await block.press("ControlOrMeta+a");
  await block.press("ControlOrMeta+k");
  await expect(block).toHaveValue(/^\[\[docs\]\(/);
  await expect(palette).toHaveCount(0);
});
