import { afterEach, describe, expect, it, vi } from "vitest";
import { createAdminPage } from "./page";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a page that failed to build", () => {
  it("is not kept: the next request builds it", async () => {
    const digest = vi
      .spyOn(crypto.subtle, "digest")
      .mockRejectedValueOnce(new Error("digest failed"));
    const page = createAdminPage({ css: "body{}", js: "export {};" });

    await expect(page()).rejects.toThrow("digest failed");
    const built = await page();

    expect(built.isDocumentPath("/")).toBe(true);
    expect(digest).toHaveBeenCalledTimes(4);
  });
});
