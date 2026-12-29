// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatePanel } from "./state-panel";

afterEach(cleanup);

describe("a panel of state that asks for no alert and no focus", () => {
  it("is a region named by its title, and is not announced as an alert", () => {
    render(
      <StatePanel title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    expect(screen.getByRole("region", { name: "Titulo" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves its title out of the reach of the focus and of the Tab key", () => {
    render(
      <StatePanel title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    const title = screen.getByRole("heading", { name: "Titulo" });
    expect(title.hasAttribute("tabindex")).toBe(false);
  });

  it("draws the icon before the text of the title", () => {
    render(
      <StatePanel icon={<svg aria-hidden="true" />} title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    const title = screen.getByRole("heading", { name: "Titulo" });
    expect(title.firstChild?.contains(title.querySelector("svg"))).toBe(true);
  });
});
