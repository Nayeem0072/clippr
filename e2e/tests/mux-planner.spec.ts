import { test, expect, uid } from "../fixtures";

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

test.describe("Daily Planner in Mux", () => {
  test("the Daily Planner drawer adds and ticks tasks, counts open ones, and closes with Escape", async ({ page, auth }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const token = await login(auth, "mxpl");
    const r = await page.request.post(`${API}/planner/tasks`, {
      headers: { authorization: `Bearer ${token}` },
      data: { date: localDay(), text: "Carry the torch" },
    });
    expect(r.status()).toBe(201);

    await page.goto("/mux");
    const toggle = page.getByRole("button", { name: "Daily Planner, 1 open" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText(/^Daily Planner/);
    await expect(toggle.locator(".mux-planner-count")).toHaveText("1");
    await toggle.click();

    const drawer = page.getByRole("dialog", { name: "Daily Planner" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Carry the torch")).toBeVisible();

    await drawer.getByRole("textbox", { name: "New task" }).fill("Review the drawer");
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
    await expect(drawer.getByText("Review the drawer")).toBeVisible();
    await expect(page.getByRole("button", { name: "Daily Planner, 2 open" })).toBeVisible();

    const torch = drawer.getByRole("checkbox", { name: "Carry the torch" });
    await torch.click();
    await expect(torch).toBeChecked();
    await expect(page.getByRole("button", { name: "Daily Planner, 1 open" })).toBeVisible();

    await drawer.getByRole("tab", { name: "Previous days" }).click();
    await expect(drawer.getByText("No previous days yet")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: "Daily Planner, 1 open" })).toBeFocused();
  });

  test("a carried-over task opens its first day inside the drawer, and Escape in the drop box keeps the drawer open", async ({ page, auth }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const token = await login(auth, "mxplc");
    const r = await page.request.post(`${API}/planner/tasks`, {
      headers: { authorization: `Bearer ${token}` },
      data: { date: localDay(-1), text: "Left from yesterday" },
    });
    expect(r.status()).toBe(201);

    await page.goto("/mux");
    await page.getByRole("button", { name: "Daily Planner, 1 open" }).click();
    const drawer = page.getByRole("dialog", { name: "Daily Planner" });

    await drawer.getByText("Left from yesterday").hover();
    await drawer.getByRole("button", { name: "Drop Left from yesterday" }).click();
    await drawer.getByRole("textbox", { name: "Other reason" }).press("Escape");
    await expect(drawer.getByRole("textbox", { name: "Other reason" })).toHaveCount(0);
    await expect(drawer).toBeVisible();

    await drawer.getByRole("button", { name: `from ${shortDay(-1)}` }).click();
    expect(new URL(page.url()).pathname).toBe("/mux");
    await expect(drawer.getByRole("tab", { name: "Previous days" })).toHaveAttribute("aria-selected", "true");
    await expect(drawer.getByTestId("planner-day-tasks").getByText("Left from yesterday")).toBeVisible();
  });

  test("with nothing open the button has no count, and on a phone the planner is a bottom sheet", async ({ page, auth }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await login(auth, "mxplm");
    await page.goto("/mux");

    await page.getByRole("button", { name: "Daily Planner", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Daily Planner" });
    await expect(sheet).toHaveAttribute("aria-modal", "true");
    await expect(sheet.getByText("Nothing planned yet")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
});
