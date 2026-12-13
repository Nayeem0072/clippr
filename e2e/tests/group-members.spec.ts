import { test, expect, uid } from "../fixtures";

test("a group member's name links to their profile", async ({ page, auth }) => {
  const id = uid();
  const handle = `gmem-${id}`;
  const token = await auth.createAndLogin({
    handle, email: `${handle}@example.com`, password: "password123", displayName: "Member",
  });
  const slug = `members-${id}`;
  const res = await page.request.post("http://localhost:5173/api/groups", {
    headers: { Authorization: `Bearer ${token}` },
    data: { slug, name: "Members Group", visibility: "private" },
  });
  expect(res.status()).toBe(201);

  await page.goto(`/groups/${slug}/members`);
  await page.getByRole("link", { name: new RegExp(`@${handle}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/${handle}$`));
});
