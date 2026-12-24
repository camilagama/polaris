import { describe, expect, it } from "vitest";
import { environmentText } from "./app";
import { buttons, byTag } from "./test-dom";
import { flush, json, mount, OWNER, screenContext } from "./test-page";

const READER = { ...OWNER, capabilities: ["access_log:read"] };

describe("the environment named in a review", () => {
  it("says it was not informed, never an empty value, when the Worker did not say", () => {
    expect(environmentText(screenContext({ environment: "unknown" }))).toBe(
      "não informado"
    );
  });
});

describe("a screen the operator may not open", () => {
  it("is an area named by its own title", async () => {
    const { root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext({ screen: "registro" })
    );

    const [area] = byTag(root, "section");
    const title = byTag(root, "h2")[0]?.getAttribute("id");
    expect(title).toEqual(expect.any(String));
    expect(area?.getAttribute("aria-labelledby")).toBe(title);
  });
});

describe("the screen mounted by Tentar de novo", () => {
  it("can take the focus on its title, which a browser only gives to a heading with tabindex", async () => {
    const page = await mount(
      [json(READER)],
      new Error("down"),
      undefined,
      screenContext({ screen: "registro" })
    );

    buttons(page.root, "Tentar de novo")[0]?.click();
    await flush();

    const [title] = byTag(page.root, "h2");
    expect(title?.getAttribute("tabindex")).toBe("-1");
    expect(page.document.activeElement).toBe(title);
  });
});
