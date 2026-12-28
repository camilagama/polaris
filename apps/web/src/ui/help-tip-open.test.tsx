// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpTip } from "@/ui/help-tip";

/** The (i) open: what a screen reader reads of the box, where the focus goes and comes back, and the link. */
const ABOUT = "Meta do mês";
const TEXT = "Quanto falta para a meta. Compara com o mês passado.";
const LINK = { href: "/dashboard?aba=metas", label: "Ver a meta" };

let unmount: (() => void) | null = null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <HelpTip about={ABOUT} link={LINK}>
        {TEXT}
      </HelpTip>
    )
  );
  unmount = () => act(() => root.unmount());
  return host.querySelector("button") as HTMLButtonElement;
}

const box = () => document.querySelector<HTMLElement>('[role="dialog"]');
const readBy = (attribute: string) =>
  document.getElementById(box()?.getAttribute(attribute) ?? "")?.textContent;

async function open() {
  const button = mount();
  await act(async () => {
    button.focus();
    button.click();
    await Promise.resolve();
  });
  // the focus moves into the box a frame after it is drawn
  await vi.waitFor(() =>
    expect(box()?.contains(document.activeElement)).toBe(true)
  );
  return button;
}

describe("HelpTip aberto", () => {
  it("o foco vai para a caixa, não para o link", async () => {
    await open();

    expect(document.activeElement).toBe(box());
  });

  it("o leitor de tela ouve o título como nome da caixa e o texto como descrição", async () => {
    await open();

    expect(readBy("aria-labelledby")).toBe(ABOUT);
    expect(readBy("aria-describedby")).toBe(TEXT);
  });

  it("o link pedido aparece com o rótulo e o endereço dele", async () => {
    await open();

    const link = box()?.querySelector("a");
    expect(link?.textContent).toBe(LINK.label);
    expect(link?.getAttribute("href")).toBe(LINK.href);
  });

  it("Esc fecha e devolve o foco ao botão", async () => {
    const button = await open();

    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(box()).toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });
});

describe("HelpTip com o mouse parado em cima", () => {
  it("não abre: só por clique, toque, Enter ou Espaço", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const button = mount();

    await act(async () => {
      for (const type of ["pointerenter", "pointerover"]) {
        button.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerType: "mouse" })
        );
      }
      for (const type of ["mouseover", "mouseenter", "mousemove"]) {
        button.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      }
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(box()).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});
