import { test, expect, uid } from "../fixtures";
import type { Page } from "@playwright/test";

const ORIGIN = "http://localhost:5173";

function user(prefix: string) {
  const id = uid();
  return {
    handle: `${prefix}-${id}`.slice(0, 32),
    email: `${prefix}-${id}@example.com`,
    password: "password123",
    displayName: `${prefix} tester`,
  };
}

async function create(page: Page, token: string, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post(`${ORIGIN}/api/documents`, {
    headers: { authorization: `Bearer ${token}` },
    data: { privacy: "private", ...data },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).slug;
}

const CODE = Array.from({ length: 20 }, (_, i) => `echo "step ${i + 1}"`).join("\n");

for (const vp of [
  { name: "desktop", width: 1280, height: 860 },
  { name: "mobile", width: 375, height: 760 },
]) {
  test.describe(`Paste embeds (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("a Markdown paste shows the pastes it links to on their own line", async ({ page, auth }) => {
      const other = await auth.signupViaApi(user("emo"));
      const secret = await create(page, other, { title: "Their secret plan", content: "hidden", language: "plaintext" });
      const theirList = await create(page, other, { title: "Their list", content: "- [ ] Not yours", language: "checklist", privacy: "public" });

      const me = user("emb");
      const token = await auth.createAndLogin(me);
      const code = await create(page, token, { title: "deploy.sh", content: CODE, language: "bash" });
      const check = await create(page, token, { title: "Release checklist", content: "- [x] Changelog\n- [ ] Smoke test", language: "checklist" });
      const arch = await create(page, token, {
        title: "Architecture",
        content: `The API is one Hono app.\n\n${ORIGIN}/docs/${code}\n`,
        language: "markdown",
      });
      const outer = await create(page, token, {
        title: "Release plan",
        language: "markdown",
        content: [
          "# Release plan",
          `${ORIGIN}/docs/${code}`,
          `<${ORIGIN}/docs/${check}>`,
          `/docs/${secret}`,
          `${ORIGIN}/docs/${arch}`,
          `${ORIGIN}/docs/${theirList}`,
          `Read ${ORIGIN}/docs/${code} inline.`,
          "```",
          `${ORIGIN}/docs/${code}`,
          "```",
        ].join("\n\n"),
      });

      await page.goto(`/docs/${outer}`);
      const embeds = page.locator(".md-doc > [data-testid='paste-embed']");
      await expect(embeds).toHaveCount(5);
      await expect(page.getByRole("heading", { name: "Release plan", level: 1 }).last()).toBeVisible();

      const codeCard = embeds.nth(0);
      await expect(codeCard.locator(".paste-embed-title")).toHaveText("deploy.sh");
      await expect(codeCard.locator(".paste-embed-meta")).toContainText("Bash");
      await expect(codeCard.getByRole("link", { name: "Open ↗" })).toHaveAttribute("href", `/docs/${code}`);
      await expect(codeCard).toContainText('echo "step 1"');
      if (vp.name === "mobile") await expect(codeCard.locator(".paste-embed-owner")).toBeHidden();
      else await expect(codeCard.locator(".paste-embed-owner")).toHaveText(` · @${me.handle}`);
      const clip = codeCard.locator(".paste-embed-clip");
      await expect(clip).toHaveCount(1);
      expect(await clip.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await codeCard.getByRole("button", { name: "Show all 20 lines" }).click();
      await expect(clip).toHaveCount(0);
      await expect(codeCard).toContainText('echo "step 20"');

      const checkCard = embeds.nth(1);
      await expect(checkCard.locator(".paste-embed-title")).toHaveText("Release checklist");
      await expect(checkCard.getByRole("checkbox")).toHaveCount(2);
      const listStyle = await checkCard.locator("li").first().evaluate((el) => getComputedStyle(el).listStyleType);
      expect(listStyle).toBe("none");
      const smoke = checkCard.getByRole("checkbox", { name: "Smoke test" });
      await expect(smoke).toBeEnabled();
      await smoke.check();
      await expect(checkCard).toContainText("2 of 2 done");
      await expect
        .poll(async () => {
          const res = await page.request.get(`${ORIGIN}/api/documents/${check}?count_view=0`, { headers: { Authorization: `Bearer ${token}` } });
          return (await res.json()).doc.content;
        })
        .toBe("- [x] Changelog\n- [x] Smoke test");

      const theirCard = embeds.nth(4);
      await expect(theirCard.locator(".paste-embed-title")).toHaveText("Their list");
      await expect(theirCard.getByRole("checkbox", { name: "Not yours" })).toBeDisabled();

      const locked = embeds.nth(2);
      await expect(locked).toHaveText("You don't have access to this paste.");
      await expect(page.getByText("Their secret plan")).toHaveCount(0);

      const archCard = embeds.nth(3);
      await expect(archCard.locator(".paste-embed-title")).toHaveText("Architecture");
      await expect(archCard.locator("[data-testid='paste-embed']")).toHaveCount(0);
      await expect(archCard.getByRole("link", { name: `${ORIGIN}/docs/${code}` })).toBeVisible();

      await expect(page.locator(".md-run").getByRole("link", { name: `${ORIGIN}/docs/${code}` })).toHaveCount(1);
      await expect(page.locator(".md-run pre")).toContainText(`${ORIGIN}/docs/${code}`);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      await checkCard.getByRole("link", { name: "Open ↗" }).click();
      await page.waitForURL(`**/docs/${check}`);
      await page.getByRole("checkbox", { name: "Changelog" }).uncheck();
      await expect(page.getByText("1 of 2 done")).toBeVisible();
      await page.goBack();
      await page.waitForURL(`**/docs/${outer}`);
      await expect(embeds.nth(1).getByRole("checkbox", { name: "Changelog" })).not.toBeChecked();
      await expect(embeds.nth(1)).toContainText("1 of 2 done");
    });

    test("embed a paste from the Block menu and the Normal toolbar", async ({ page, auth }) => {
      const token = await auth.createAndLogin(user("emi"));
      const code = await create(page, token, { title: "deploy.sh", content: "echo hi", language: "bash" });
      const check = await create(page, token, { title: "Release checklist", content: "- [ ] Smoke test", language: "checklist" });

      await page.goto("/new");
      await page.getByRole("tab", { name: "Markdown" }).click();
      await page.getByRole("button", { name: "Block", exact: true }).click();
      const editor = page.getByTestId("block-editor");
      await editor.getByRole("button", { name: "Edit block 1" }).click();
      await page.keyboard.type("Intro");
      await page.keyboard.press("Enter");
      await page.keyboard.type("/pas");
      await expect(page.getByRole("option", { name: /Paste/ })).toBeVisible();
      await page.keyboard.press("Enter");

      const dialog = page.getByRole("dialog", { name: "Embed a paste" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Readers who can't see a paste you embed get a locked box instead.");
      await dialog.getByRole("button", { name: /deploy\.sh/ }).click();
      await expect(dialog).toHaveCount(0);
      await expect(editor.getByTestId("paste-embed").locator(".paste-embed-title")).toHaveText("deploy.sh");

      await page.getByRole("button", { name: "Normal", exact: true }).click();
      const cm = page.locator(".md-editor .cm-content");
      await expect(cm).toContainText(`${ORIGIN}/docs/${code}`);
      await cm.click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.getByRole("button", { name: "Embed paste" }).click();
      await page.getByRole("dialog", { name: "Embed a paste" }).getByRole("button", { name: /Release checklist/ }).click();
      await expect(cm).toContainText(`${ORIGIN}/docs/${check}`);
      await expect(page.locator(".md-editor .cm-paste-embed")).toHaveCount(2);

      await page.getByRole("tab", { name: "Preview" }).click();
      await expect(page.locator(".md-editor [data-testid='paste-embed']")).toHaveCount(2);
      await expect(page.locator(".md-editor").getByRole("checkbox", { name: "Smoke test" })).toBeDisabled();

      await page.getByPlaceholder("Untitled document").fill("With embeds");
      await page.getByRole("button", { name: /^Save( paste)?$/i }).click();
      await page.waitForURL(/\/docs\//);
      const slug = page.url().split("/docs/")[1];
      const res = await page.request.get(`${ORIGIN}/api/documents/${slug}`, { headers: { Authorization: `Bearer ${token}` } });
      expect((await res.json()).doc.content).toBe(`Intro\n\n${ORIGIN}/docs/${code}\n\n${ORIGIN}/docs/${check}`);
      await expect(page.locator("[data-testid='paste-embed']")).toHaveCount(2);
    });
  });
}
