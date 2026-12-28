// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HideValuesButton } from "./hidden-values";
import { ListTotalFooter } from "./list-total-footer";

const help = { about: "Vendas do período", text: "Sem as devoluções." };

let unmount: (() => void) | null = null;

function mount(content: ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(content));
  unmount = () => act(() => root.unmount());
  return host;
}

const button = (name: string) =>
  document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);

const click = (name: string) =>
  act(async () => {
    button(name)?.click();
    // lets what the click scheduled run inside this act
    await Promise.resolve();
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

// the choice of hiding the values is the page's, not the screen's: it is put back for the next case
afterEach(async () => {
  if (button("Esconder valores")?.getAttribute("aria-pressed") === "true") {
    await click("Esconder valores");
  }
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
});

describe("ListTotalFooter: o rótulo com o (i)", () => {
  it.each([
    ["Vendas líquidas do período", "período"],
    ["Vendas", "Vendas"],
  ])(
    "%s: lido uma vez, e só a última palavra fica junto do (i)",
    (label, last) => {
      mount(
        <ListTotalFooter count="" help={help} label={label} value={null} />
      );

      const glued = button(`Sobre ${help.about}`)?.parentElement;

      expect(glued?.textContent).toBe(last);
      expect(glued?.parentElement?.textContent).toBe(label);
    }
  );

  it("o (i) abre com a explicação", async () => {
    mount(<ListTotalFooter count="" help={help} value={null} />);

    await click(`Sobre ${help.about}`);

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(help.text)
    );
  });
});

describe("ListTotalFooter: o valor", () => {
  it('lendo diz "Lendo…" e não mostra o total que ainda não vale', () => {
    const host = mount(
      <ListTotalFooter count="" value="R$ 1.454,41" valueLoading />
    );

    expect(host.textContent).toContain("Lendo…");
    expect(host.textContent).not.toContain("1.454,41");
  });

  it('lido, "Lendo…" sai', () => {
    const host = mount(
      <ListTotalFooter count="" value="R$ 1.454,41" valueLoading={false} />
    );

    expect(host.textContent).toContain("1.454,41");
    expect(host.textContent).not.toContain("Lendo…");
  });

  it("some com Esconder valores, também para o leitor de tela", async () => {
    const host = mount(
      <>
        <HideValuesButton />
        <ListTotalFooter count="14 vendas" value="R$ 1.454,41" />
      </>
    );

    await click("Esconder valores");

    expect(host.textContent).not.toContain("1.454");
    expect(host.textContent).toContain("valor escondido");
  });
});
