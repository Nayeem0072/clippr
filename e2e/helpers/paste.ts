import type { Page } from "@playwright/test";

export interface PasteOptions {
  title?: string;
  content: string;
  privacy?: "public" | "org" | "private";
  language?: string;
}

export class PasteHelper {
  constructor(private page: Page) {}

  async createViaApi(token: string, opts: PasteOptions): Promise<string> {
    const res = await this.page.request.post("http://localhost:5173/api/documents", {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true",
      },
      data: {
        title: opts.title ?? "Test Paste",
        content: opts.content,
        language: opts.language ?? "plaintext",
        privacy: opts.privacy ?? "public",
      },
    });
    const body = await res.json();
    if (!body.slug) throw new Error(`Create paste failed: ${JSON.stringify(body)}`);
    return body.slug as string;
  }

  async createViaUI(opts: PasteOptions): Promise<string> {
    await this.page.goto("/new");
    if (opts.title) {
      await this.page.getByRole("textbox", { name: "Title" }).fill(opts.title);
    }
    await this.page.locator(".cm-content").click();
    await this.page.keyboard.insertText(opts.content);
    if (opts.privacy && opts.privacy !== "public") {
      await this.page.getByLabel("Who can see it").selectOption(opts.privacy);
    }
    await this.page.getByRole("button", { name: /^Save( paste)?$/i }).click();
    await this.page.waitForURL(/\/docs\//, { timeout: 10000 });
    const url = this.page.url();
    return url.split("/docs/")[1].replace(/\/$/, "");
  }
}
