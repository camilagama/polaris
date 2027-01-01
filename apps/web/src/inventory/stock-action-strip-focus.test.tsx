// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StockActionStrip } from "./stock-action-strip";
import type { StockAttentionLink } from "./stock-list-model";

const noop = () => undefined;

afterEach(cleanup);

const withoutStock: StockAttentionLink = {
  href: "/inventory?filtro=sem-saldo",
  id: "without-stock",
  text: "1 item sem saldo",
};
const lowStock = (text: string): StockAttentionLink => ({
  href: "/inventory?filtro=saldo-baixo",
  id: "low-stock",
  text,
});
const unknownCost = (text: string): StockAttentionLink => ({
  href: "/inventory?filtro=sem-custo",
  id: "unknown-cost",
  text,
});

const strip = (links: StockAttentionLink[]) => (
  <StockActionStrip links={links} onApply={noop} unavailable={false} />
);

describe("StockActionStrip focus when a count reaches the cap", () => {
  it.each([
    {
      capped: [withoutStock, lowStock("100 ou mais com saldo baixo")],
      exact: [withoutStock, lowStock("100 com saldo baixo")],
      where: "saldo baixo depois de outro link",
    },
    {
      capped: [withoutStock, unknownCost("100 ou mais sem custo")],
      exact: [withoutStock, unknownCost("100 sem custo")],
      where: "sem custo depois de outro link",
    },
    {
      capped: [
        lowStock("100 ou mais itens com saldo baixo"),
        unknownCost("1 sem custo"),
      ],
      exact: [
        lowStock("100 itens com saldo baixo"),
        unknownCost("1 sem custo"),
      ],
      where: "saldo baixo em primeiro",
    },
    {
      capped: [unknownCost("100 ou mais itens sem custo")],
      exact: [unknownCost("100 itens sem custo")],
      where: "sem custo sozinho",
    },
  ])(
    "keeps the focus on the same link, both ways: $where",
    ({ capped, exact }) => {
      const view = render(strip(exact));
      const href = capped.find((item) => item.text.includes("ou mais"))?.href;
      const drawn = () =>
        screen
          .getAllByRole("link")
          .find((anchor) => anchor.getAttribute("href") === href);
      const focused = drawn();
      focused?.focus();
      expect(document.activeElement).toBe(focused);

      view.rerender(strip(capped));
      expect(drawn()?.textContent).toContain("mais");
      expect(drawn()).toBe(focused);
      expect(document.activeElement).toBe(focused);

      view.rerender(strip(exact));
      expect(drawn()?.textContent).not.toContain("mais");
      expect(drawn()).toBe(focused);
      expect(document.activeElement).toBe(focused);
    }
  );
});
