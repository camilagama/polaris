// @vitest-environment happy-dom
import {
  cleanup,
  render as renderInDom,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { SaleDraftBar } = await import("./sale-draft-bar");

const NOTICE =
  "Camiseta do teste · Azul: preço de tabela atualizado para R$ 38,00; o preço cobrado continua R$ 45,50.";

const clear = () => undefined;

const NEW_DAY =
  "Esta venda começou ontem. Ela será registrada com a data de hoje.";

const render = (
  newDayNotice: string | null = null,
  notice: string | null = NOTICE
) =>
  renderToStaticMarkup(
    <SaleDraftBar
      canClear
      count={{ lines: 1, units: 1 }}
      newDayNotice={newDayNotice}
      notice={notice}
      onClear={clear}
      open={false}
    />
  );

const renderClient = (
  newDayNotice: string | null = null,
  notice: string | null = NOTICE
) =>
  renderInDom(
    <SaleDraftBar
      canClear
      count={{ lines: 1, units: 1 }}
      newDayNotice={newDayNotice}
      notice={notice}
      onClear={clear}
      open={false}
    />
  );

const textOf = (markup: string) =>
  markup
    .split("<")
    .map((piece) => piece.slice(piece.indexOf(">") + 1))
    .join("");

describe("the notice of the cart that came back, with Esconder valores", () => {
  beforeEach(() => {
    state.hidden = false;
  });

  afterEach(cleanup);

  it("writes the notice as it is while the values show", () => {
    expect(textOf(render())).toBe(NOTICE);
  });

  it("leaves the live region empty on the first render, so the new-day sentence arrives as a change", () => {
    const html = render(NEW_DAY, null);
    expect(html).not.toContain(NEW_DAY);
    expect(html).toContain(
      '<div aria-live="polite" class="empty:absolute"></div>'
    );
  });

  it("puts the new-day sentence in the live region as plain text after the mount, without the warning alert", () => {
    const { container } = renderClient(NEW_DAY, null);
    const region = container.querySelector('[aria-live="polite"]');
    const sentence = region?.querySelector("p");
    expect(sentence?.textContent).toBe(NEW_DAY);
    expect(sentence?.className).toContain("text-support");
    expect(region?.querySelectorAll('[role="alert"]').length).toBe(0);
  });

  it("keeps the recovered-cart notice in the first render", () => {
    expect(render(NEW_DAY)).toContain("Camiseta do teste");
  });

  it("writes each amount of the notice in the face of the words, outside the words around it", () => {
    const { container } = renderClient();
    const notice = container.querySelector(
      '[data-slot="alert"]'
    ) as HTMLElement;
    for (const text of ["R$ 38,00", "R$ 45,50"]) {
      const amount = within(notice).getByText(text);
      expect(amount.className).toContain("tabular-nums");
      expect(amount.className).not.toContain("font-mono");
    }
    expect(notice.textContent).toBe(NOTICE);
  });

  it("masks each amount of the notice and keeps the words", () => {
    state.hidden = true;
    const html = render();
    expect(html).not.toContain("38,00");
    expect(html).not.toContain("45,50");
    expect(textOf(html)).toContain(
      "Camiseta do teste · Azul: preço de tabela atualizado para R$ ••••"
    );
    expect(textOf(html)).toContain("o preço cobrado continua R$ ••••");
  });
});

const LIVE_SALE = { lines: 3, units: 8 };
const EMPTY_SALE = { lines: 0, units: 0 };
const ANY_QUESTION = /Isso tira da venda/;
const ASKED_TEXT = "Isso tira da venda 3 linhas e 8 unidades.";

function SaleThatEmptiesOnClear({ onClear }: { onClear: () => void }) {
  const [count, setCount] = useState(LIVE_SALE);
  const putTogetherAnother = useCallback(
    () => setCount({ lines: 1, units: 2 }),
    []
  );
  const handleClear = useCallback(() => {
    onClear();
    setCount(EMPTY_SALE);
  }, [onClear]);
  return (
    <>
      <button onClick={putTogetherAnother} type="button">
        Montar outra venda
      </button>
      <SaleDraftBar
        canClear
        count={count}
        newDayNotice={null}
        notice={null}
        onClear={handleClear}
        open
      />
    </>
  );
}

describe("the question of Limpar venda", () => {
  afterEach(cleanup);

  it("keeps the counts it asked with while the dialog leaves, never zero lines and zero units", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    renderInDom(<SaleThatEmptiesOnClear onClear={onClear} />);
    await user.click(screen.getByRole("button", { name: "Limpar venda" }));
    const description = screen.getByText(ASKED_TEXT);
    const seen: string[] = [];
    const watcher = new MutationObserver(() => {
      seen.push(document.body.textContent ?? "");
    });
    watcher.observe(document.body, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    await user.click(
      within(screen.getByRole("dialog", { hidden: true })).getByRole("button", {
        name: "Limpar venda",
      })
    );
    watcher.disconnect();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(description.textContent).toBe(ASKED_TEXT);
    expect(seen.join("\n")).not.toContain("0 linhas");
    expect(document.body.textContent).not.toContain("0 linhas e 0 unidades");
  });

  it("says the new counts when it opens again after another sale is put together", async () => {
    const user = userEvent.setup();
    renderInDom(<SaleThatEmptiesOnClear onClear={clear} />);
    await user.click(screen.getByRole("button", { name: "Limpar venda" }));
    await user.click(
      within(screen.getByRole("dialog", { hidden: true })).getByRole("button", {
        name: "Cancelar",
      })
    );
    await user.click(
      screen.getByRole("button", { name: "Montar outra venda" })
    );
    await user.click(screen.getByRole("button", { name: "Limpar venda" }));
    expect(
      screen.getByText("Isso tira da venda 1 linha e 2 unidades.")
    ).toBeTruthy();
    expect(screen.queryByText(ASKED_TEXT)).toBeNull();
  });

  it("clears at once, with no dialog, when the sale has no line", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    renderInDom(
      <SaleDraftBar
        canClear
        count={EMPTY_SALE}
        newDayNotice={null}
        notice={null}
        onClear={onClear}
        open
      />
    );
    await user.click(screen.getByRole("button", { name: "Limpar venda" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    expect(screen.queryByText(ANY_QUESTION)).toBeNull();
  });
});
