import { test, expect, uid } from "../fixtures";
import type { Page } from "@playwright/test";

const API = "http://localhost:5173/api";

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shortDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};

async function login(auth: any, prefix: string) {
  const id = uid();
  return auth.createAndLogin({
    handle: `${prefix}-${id}`.slice(0, 32),
    email: `${prefix}-${id}@example.com`,
    password: "password123",
    displayName: `${prefix} tester`,
  }) as Promise<string>;
}

async function addViaApi(page: Page, token: string, text: string, date = localDay()) {
  const r = await page.request.post(`${API}/planner/tasks`, {
    headers: { authorization: `Bearer ${token}` },
    data: { date, text },
  });
  expect(r.status()).toBe(201);
}

async function apiTexts(page: Page, token: string) {
  const r = await page.request.get(`${API}/planner?date=${localDay()}`, { headers: { authorization: `Bearer ${token}` } });
  return ((await r.json()).tasks as { text: string }[]).map((t) => t.text);
}

async function addTask(page: Page, text: string) {
  await page.getByRole("textbox", { name: "New task" }).fill(text);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByTestId("planner-today").getByText(text)).toBeVisible();
}

test.describe("Daily Planner", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test("open from the menu, add, tick and delete tasks", async ({ page, auth }) => {
    const token = await login(auth, "pl");
    await page.getByRole("link", { name: "Daily Planner" }).click();
    await page.waitForURL("**/planner");
    await expect(page.getByRole("heading", { name: "Daily Planner" })).toBeVisible();
    await expect(page.getByText("Nothing planned yet")).toBeVisible();

    await addTask(page, "Write the spec");
    await addTask(page, "Buy groceries");
    const list = page.getByTestId("planner-today");
    const spec = list.getByRole("checkbox", { name: "Write the spec" });
    await spec.click();
    await expect(spec).toBeChecked();
    await expect(page.getByText("1 of 2 done")).toBeVisible();
    await expect(list.getByText("Write the spec")).toHaveCSS("text-decoration-line", "line-through");

    await page.reload();
    await expect(page.getByTestId("planner-today").getByRole("checkbox", { name: "Write the spec" })).toBeChecked();

    // A task added today is deleted straight away, no questions asked.
    await page.getByTestId("planner-today").getByText("Buy groceries").hover();
    await page.getByRole("button", { name: "Delete Buy groceries" }).click();
    await expect(page.getByText("Buy groceries")).toHaveCount(0);
    await expect.poll(() => apiTexts(page, token)).toEqual(["Write the spec"]);

    await page.getByRole("tab", { name: "Previous days" }).click();
    await expect(page.getByText("No previous days yet")).toBeVisible();
  });

  test("reorder by dragging and with Alt+arrows", async ({ page, auth }) => {
    const token = await login(auth, "plr");
    for (const t of ["One", "Two", "Three"]) await addViaApi(page, token, t);
    await page.goto("/planner");
    const list = page.getByTestId("planner-today");
    await expect(list.getByText("Three")).toBeVisible();

    const handles = list.getByTestId("planner-handle");
    await list.getByText("Three").hover();
    const from = (await handles.nth(2).boundingBox())!;
    const to = (await handles.nth(0).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => apiTexts(page, token)).toEqual(["Three", "One", "Two"]);

    await list.getByRole("checkbox", { name: "Three" }).focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => apiTexts(page, token)).toEqual(["One", "Three", "Two"]);
    await page.keyboard.press("Alt+ArrowUp");
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => apiTexts(page, token)).toEqual(["Three", "One", "Two"]);
  });

  test("carried-over tasks link to their first day and are dropped with a reason", async ({ page, auth }) => {
    const token = await login(auth, "plc");
    await addViaApi(page, token, "Review the PR", localDay(-1));
    await page.goto("/planner");

    const list = page.getByTestId("planner-today");
    await expect(page.getByText("1 carried over")).toBeVisible();
    await list.getByRole("link", { name: `from ${shortDay(-1)}` }).click();
    await expect(page.getByRole("tab", { name: "Previous days" })).toHaveAttribute("aria-selected", "true");
    const day = page.getByTestId("planner-day-tasks");
    await expect(day.getByText("Review the PR")).toBeVisible();
    await expect(day.getByText("→ carried over")).toBeVisible();

    await page.getByRole("tab", { name: "Today" }).click();
    await page.getByTestId("planner-today").getByText("Review the PR").hover();
    await page.getByRole("button", { name: "Drop Review the PR" }).click();
    await page.getByRole("button", { name: "Keep task" }).click();
    await expect(page.getByTestId("planner-today").getByText("Review the PR")).toBeVisible();

    // Ticked today, it stays on today's record: no way to drop it until it is unticked.
    const box = page.getByTestId("planner-today").getByRole("checkbox", { name: "Review the PR" });
    await box.click();
    await expect(box).toBeChecked();
    await expect(page.getByRole("button", { name: "Drop Review the PR" })).toHaveCount(0);
    await box.click();
    await expect(box).not.toBeChecked();

    await page.getByTestId("planner-today").getByText("Review the PR").hover();
    await page.getByRole("button", { name: "Drop Review the PR" }).click();
    await page.getByRole("button", { name: "Done elsewhere" }).click();
    await expect(page.getByText("Nothing planned yet")).toBeVisible();

    await page.getByRole("tab", { name: "Previous days" }).click();
    await page.getByRole("button", { name: /0 of 1 done/ }).click();
    const past = page.getByTestId("planner-day-tasks");
    await expect(past.getByText(`dropped ${shortDay(0)}`)).toBeVisible();
    await expect(past.getByText("Note: Done elsewhere")).toBeVisible();
  });

  test("each user sees only their own planner, and signed-out visitors are sent to log in", async ({ page, auth, browser }) => {
    const token = await login(auth, "pla");
    await addViaApi(page, token, "Alice only");

    const other = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const otherPage = await other.newPage();
    const { AuthHelper } = await import("../helpers/auth");
    await login(new AuthHelper(otherPage), "plb");
    await otherPage.goto("/planner");
    await expect(otherPage.getByText("Nothing planned yet")).toBeVisible();
    await expect(otherPage.getByText("Alice only")).toHaveCount(0);
    await other.close();

    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    await anonPage.goto("/planner");
    await anonPage.waitForURL(/\/login/);
    await anon.close();
  });
});
