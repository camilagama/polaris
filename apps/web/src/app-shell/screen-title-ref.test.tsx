// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { HelpTip } from "@/ui/help-tip";
import { ScreenTitle } from "./screen-title";

describe("ScreenTitle com help leva o foco ao título", () => {
  it("o ref e o tabIndex chegam ao h1, e o botão do (i) vem depois dele na ordem do DOM", () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const ref = createRef<HTMLHeadingElement>();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        <ScreenTitle
          help={<HelpTip about="Aparelhos">Os aparelhos do Polaris.</HelpTip>}
          ref={ref}
          tabIndex={-1}
        >
          Aparelhos
        </ScreenTitle>
      );
    });
    const heading = host.querySelector("h1");
    expect(ref.current).toBe(heading);
    expect(heading?.getAttribute("tabindex")).toBe("-1");
    const line = heading?.parentElement;
    expect(line?.className).toBe("flex items-center gap-1");
    expect(line?.firstElementChild).toBe(heading);
    expect(line?.lastElementChild?.getAttribute("aria-label")).toBe(
      "Sobre Aparelhos"
    );
    act(() => ref.current?.focus());
    expect(document.activeElement).toBe(heading);
    act(() => root.unmount());
    host.remove();
  });
});
