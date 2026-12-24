import { test, expect, uid } from "../fixtures";
import { expireLink } from "../helpers/db";

const user = (prefix: string) => {
  const id = `${prefix}-${uid()}`;
  return { handle: id, email: `${id}@example.com`, password: "password123", displayName: prefix };
};

test.describe("Secret links", () => {
  test("a paste opens for some days, closes to its title, and opens again when a visitor asks", async ({ page, auth, browser }) => {
    await auth.createAndLogin(user("slo"));
    await page.goto("/new");
    await page.getByRole("textbox", { name: "Title" }).fill("Deploy log");
    await page.locator(".cm-content").click();
    await page.keyboard.insertText("the hidden line");
    await page.getByLabel("Who can see it").selectOption("link");
    const save = page.getByRole("button", { name: /^Save( paste)?$/i });
    await page.getByLabel("Days the link stays open").fill("0");
    await expect(save).toBeDisabled();
    await page.getByLabel("Days the link stays open").fill("2");
    await save.click();

    const panel = page.getByRole("dialog", { name: "Secret link" });
    await expect(panel).toContainText("Open until");
    const url = await panel.getByLabel("Secret link").inputValue();
    expect(url).toMatch(/\/s\/[A-Za-z0-9]{32}$/);
    const slug = page.url().match(/\/docs\/([^/?]+)/)![1];

    const guestContext = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const guest = await guestContext.newPage();
    await guest.goto(url);
    await expect(guest.getByRole("heading", { name: "Deploy log" })).toBeVisible();
    await expect(guest.getByText("the hidden line")).toBeVisible();
    await expect(guest.getByRole("link", { name: "Edit" })).toHaveCount(0);

    await expireLink(slug);
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "Deploy log" })).toBeVisible();
    await expect(guest.getByText("This link closed on")).toBeVisible();
    await expect(guest.getByText("the hidden line")).toHaveCount(0);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(guest.getByRole("button", { name: "Send request" })).toBeDisabled();
    await guest.getByLabel("Your name").fill("Sam");
    await guest.getByLabel("Message (optional)").fill("Need it for the audit");
    await guest.getByRole("button", { name: "Send request" }).click();
    await expect(guest.getByRole("status")).toContainText("Request sent");

    await page.goto(new URL(url).pathname);
    await expect(page.getByText("Your link closed on")).toBeVisible();
    await page.goto("/new");
    await page.getByTitle("Notifications").filter({ visible: true }).click();
    await page.getByRole("button", { name: /Sam \(no account\) asks to see Deploy log/ }).click();
    await expect(panel).toContainText("Closed since");
    await expect(panel.getByRole("region", { name: "Requests to open the link" })).toContainText("Need it for the audit");
    await panel.getByLabel("Days the link stays open").fill("1");
    await panel.getByRole("button", { name: "Open again" }).click();
    await expect(panel).toContainText("Open until");
    await expect(panel.getByText("Need it for the audit")).toHaveCount(0);

    await guest.goto(url);
    await expect(guest.getByText("the hidden line")).toBeVisible();

    await page.goto(`/docs/${slug}/edit`);
    await expect(page.getByText("Saving turns off")).toHaveCount(0);
    await page.getByLabel("Who can see it").selectOption("public");
    await expect(page.getByText("Saving turns off this paste's secret link for good.")).toBeVisible();
    await page.goto(`/docs/${slug}?link=1`);

    await panel.getByRole("button", { name: "Turn off this link" }).click();
    await expect(panel.getByRole("button", { name: "Create link" })).toBeVisible();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
    await guestContext.close();
  });

  test("a signed-in visitor asks with their handle, and the owner can dismiss it", async ({ page, auth, browser }) => {
    const token = await auth.createAndLogin(user("slp"));
    const r = await page.request.post("http://localhost:5173/api/documents", {
      headers: { authorization: `Bearer ${token}` },
      data: { title: "Plan", content: "- [ ] one", language: "checklist", privacy: "private", link_days: 1 },
    });
    const { slug } = await r.json();
    await page.goto(`/docs/${slug}?link=1`);
    const panel = page.getByRole("dialog", { name: "Secret link" });
    const url = await panel.getByLabel("Secret link").inputValue();

    const visitor = user("slq");
    const visitorContext = await browser.newContext();
    const other = await visitorContext.newPage();
    const signup = await other.request.post("http://localhost:5173/api/auth/signup", {
      data: { email: visitor.email, password: visitor.password, handle: visitor.handle, display_name: visitor.displayName },
    });
    await other.goto("/");
    await other.evaluate((t) => localStorage.setItem("auth_token", t), (await signup.json()).token);
    await other.goto(url);
    await expect(other.getByRole("checkbox")).toBeDisabled();
    await expireLink(slug);
    await other.reload();
    await expect(other.getByText(`You're asking as @${visitor.handle}`)).toBeVisible();
    await other.getByRole("button", { name: "Send request" }).click();
    await expect(other.getByRole("status")).toContainText("Request sent");

    await page.reload();
    await panel.getByRole("button", { name: `Dismiss the request from ${visitor.handle}` }).click();
    await expect(panel.getByText(`@${visitor.handle}`)).toHaveCount(0);
    await visitorContext.close();
  });
});
