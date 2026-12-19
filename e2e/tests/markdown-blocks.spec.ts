import { test, expect, uid } from "../fixtures";
import type { Page } from "@playwright/test";

// Markdown pastes have a Normal / Block switch; Block mode edits the same Markdown as Notion-style blocks.
async function newUser(auth: any, prefix: string) {
  const id = uid();
  const token: string = await auth.createAndLogin({
    handle: `${prefix}-${id}`.slice(0, 32),
    email: `${prefix}-${id}@example.com`,
    password: "password123",
    displayName: `${prefix} tester`,
  });
  return token;
}

async function contentOf(page: Page, token: string, slug: string): Promise<string> {
  const res = await page.request.get(`http://localhost:5173/api/documents/${slug}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return (await res.json()).doc.content;
}

const blocks = (page: Page) => page.getByTestId("block-editor");

for (const vp of [
  { name: "desktop", width: 1280, height: 860 },
  { name: "mobile", width: 375, height: 760 },
]) {
  test.describe(`Markdown block mode (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("write with blocks, save, and the choice is remembered", async ({ page, auth }) => {
      const token = await newUser(auth, "mdb");
      await page.goto("/new");
      await page.getByRole("tab", { name: "Markdown" }).click();
      await page.getByRole("button", { name: "Block", exact: true }).click();
      await expect(page.getByRole("button", { name: "Block", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("tab", { name: "Write" })).toHaveCount(0);

      // "/" menu turns the empty block into a heading.
      await blocks(page).getByRole("button", { name: "Edit block 1" }).click();
      await page.keyboard.type("/head");
      const menu = page.getByRole("listbox", { name: "Turn into" });
      await expect(menu.getByRole("option", { name: /Heading 1/ })).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(menu).toHaveCount(0);
      await page.keyboard.type("Plan");

      // Enter starts a new block; lists continue; Alt+↑ moves a block up.
      await page.keyboard.press("Enter");
      await page.keyboard.type("Intro text");
      await page.keyboard.press("Enter");
      await page.keyboard.type("- one");
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Block 4, Markdown")).toHaveValue("- ");
      await page.keyboard.type("two");
      await page.keyboard.press("Alt+ArrowUp");
      await expect(page.getByLabel("Block 3, Markdown")).toHaveValue("- two");
      await page.keyboard.press("Escape");

      await expect(blocks(page).getByRole("heading", { name: "Plan" })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      await page.getByPlaceholder("Untitled document").fill("Block notes");
      await page.getByRole("button", { name: /^Save( paste)?$/i }).click();
      await page.waitForURL(/\/docs\//);
      const slug = page.url().split("/docs/")[1];
      await expect(page.locator(".md-body").getByRole("heading", { name: "Plan" })).toBeVisible();
      expect(await contentOf(page, token, slug)).toBe("# Plan\n\nIntro text\n\n- two\n- one");

      // Block mode is remembered; Normal shows the same Markdown.
      await page.goto(`/docs/${slug}/edit`);
      await expect(page.getByRole("button", { name: "Block", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(blocks(page).getByRole("heading", { name: "Plan" })).toBeVisible();
      await page.getByRole("button", { name: "Normal", exact: true }).click();
      await expect(page.locator(".md-editor .cm-content")).toContainText("Intro text");
    });
  });
}

test("opening a paste in Block mode and saving leaves it unchanged", async ({ page, auth, paste }) => {
  const token = await newUser(auth, "mdu");
  const original = "Para one\n\n\n- loose a\n\n- loose b\n\n2. two";
  const slug = await paste.createViaApi(token, { title: "Untouched", content: original, language: "markdown" });
  await page.evaluate(() => localStorage.setItem("clippr-md-mode", "block"));
  await page.goto(`/docs/${slug}/edit`);
  await blocks(page).getByRole("button", { name: "Edit block 2" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Save( changes)?$/i }).click();
  await page.waitForURL(new RegExp(`/docs/${slug}$`));
  expect(await contentOf(page, token, slug)).toBe(original);
});

test("Mux: edit a Markdown pane in Block mode", async ({ page, auth, paste }) => {
  const token = await newUser(auth, "mdm");
  const slug = await paste.createViaApi(token, { title: "Mux md", content: "# Hello\n\nfirst", language: "markdown" });
  await page.evaluate(() => localStorage.setItem("clippr-md-mode", "block"));
  await page.goto("/mux");
  await page.getByRole("button", { name: "+ Add paste" }).click();
  await page.getByLabel("Paste link or slug").fill(slug);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const pane = page.locator(`[data-testid="mux-pane"][data-slug="${slug}"]`);
  await pane.getByRole("button", { name: "Edit", exact: true }).click();
  await pane.getByRole("button", { name: "Edit block 2" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second");
  await pane.getByRole("button", { name: "Save", exact: true }).click();
  await expect(pane.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  expect(await contentOf(page, token, slug)).toBe("# Hello\n\nfirst\n\nsecond");
});
