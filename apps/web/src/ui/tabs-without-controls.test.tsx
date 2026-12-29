// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

const mounted: (() => void)[] = [];

// The panel registers itself in an effect, so only a client render can show a tab pointing at it.
function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <Tabs defaultValue="resultado">
        <TabsList aria-label="Partes">
          <TabsTrigger value="resultado">Resultado</TabsTrigger>
          <TabsTrigger value="metas">Metas</TabsTrigger>
        </TabsList>
        <TabsContent value="resultado">O resultado do mês</TabsContent>
        <TabsContent value="metas">As metas do mês</TabsContent>
      </Tabs>
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

const tabsOf = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
];

function expectPanelNamedByItsTabOnly(
  host: HTMLElement,
  open: HTMLButtonElement | undefined,
  text: string
) {
  const panel = host.querySelector('[role="tabpanel"]:not([hidden])');
  expect(panel?.textContent).toBe(text);
  expect(open?.id).toBeTruthy();
  expect(panel?.getAttribute("aria-labelledby")).toBe(open?.id);
  expect(tabsOf(host).map((tab) => tab.getAttribute("aria-controls"))).toEqual([
    null,
    null,
  ]);
}

describe("Tabs: the panel is named by its tab, and no tab points at a panel", () => {
  it("holds for the tab open at first and for the one chosen next", async () => {
    const host = mount();
    const [resultado, metas] = tabsOf(host);
    expectPanelNamedByItsTabOnly(host, resultado, "O resultado do mês");

    act(() => {
      metas?.click();
    });

    // the panel left behind stays in the page until a frame after the click
    await vi.waitFor(() =>
      expect(host.querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
    );
    expectPanelNamedByItsTabOnly(host, metas, "As metas do mês");
  });
});
