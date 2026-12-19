import { test, expect, uid } from "../fixtures";

const MD = "- apple\n- pear\n  - nested\n\n1. first\n2. second\n\n- [ ] todo\n- [x] done\n\ntext\n\n- [ ] loose a\n\n- [x] loose b\n";

test("Markdown lists show bullets and numbers; to-dos show only their checkbox", async ({ page, auth }) => {
  const id = uid();
  const token = await auth.createAndLogin({
    handle: `ml-${id}`.slice(0, 32), email: `ml-${id}@example.com`, password: "password123", displayName: "ML",
  });
  const res = await page.request.post("http://localhost:5173/api/documents", {
    headers: { authorization: `Bearer ${token}` },
    data: { title: "Lists", content: MD, language: "markdown", privacy: "public" },
  });
  const { slug } = await res.json();
  await page.goto(`/docs/${slug}`);

  const body = page.locator(".md-body");
  const listStyle = (loc: ReturnType<typeof body.locator>) => loc.first().evaluate((el) => getComputedStyle(el).listStyleType);
  const item = (text: string) => body.locator("li", { hasText: text }).last();
  await expect(item("apple")).toBeVisible();
  expect(await listStyle(item("apple").locator("xpath=.."))).toBe("disc");
  expect(await listStyle(item("nested").locator("xpath=.."))).toBe("circle");
  expect(await listStyle(item("first").locator("xpath=.."))).toBe("decimal");
  expect(await listStyle(item("todo"))).toBe("none");
  expect(await listStyle(item("loose a"))).toBe("none");
  expect(await listStyle(item("apple"))).toBe("disc");
});
