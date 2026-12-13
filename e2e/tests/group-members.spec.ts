import { test, expect, uid } from "../fixtures";

test("a group member's name opens their profile; admin buttons don't", async ({ page, auth, org }) => {
  const id = uid();
  const mate = `gmate-${id}`;
  const mateToken = await auth.signupViaApi({
    handle: mate, email: `${mate}@example.com`, password: "password123", displayName: "Mate",
  });
  const ownerToken = await auth.createAndLogin({
    handle: `gown-${id}`, email: `gown-${id}@example.com`, password: "password123", displayName: "Owner",
  });
  const slug = `members-${id}`;
  await org.createViaApi(ownerToken, { slug, name: "Members Group", visibility: "private" });
  const code = await org.createInviteViaApi(ownerToken, slug);
  const join = await page.request.post(`http://localhost:5173/api/groups/join/${code}`, {
    headers: { Authorization: `Bearer ${mateToken}` },
  });
  expect(join.ok()).toBe(true);

  await page.goto(`/groups/${slug}/members`);
  const row = page.locator(".pp-card", { hasText: `@${mate}` });
  await row.getByRole("button", { name: "Make Admin" }).click();
  await expect(row.getByRole("button", { name: "Demote" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/groups/${slug}/members$`));

  await row.getByRole("link", { name: new RegExp(`@${mate}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/${mate}$`));
  await expect(page.getByText(`@${mate}`).first()).toBeVisible();
});
