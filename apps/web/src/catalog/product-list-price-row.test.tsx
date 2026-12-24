// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { ProductList } = await import("./product-list");

const PRICE_DIGITS = /49|79,/;
const noop = () => undefined;
const priced = (...prices: (string | null)[]) =>
  prices.map((listPrice) => ({ listPrice, sku: null, values: [] }));

function drawRow(
  overrides: Partial<ProductReadModel>,
  { isOffline = false }: { isOffline?: boolean } = {}
) {
  const status = overrides.status === "archived" ? "archived" : "active";
  render(
    <ProductList
      categories={[]}
      count="1 produto"
      isLoading={false}
      isOffline={isOffline}
      onArchive={noop}
      onDelete={noop}
      onEdit={noop}
      onManageMedia={noop}
      onManageVariants={noop}
      onRestore={noop}
      pendingAction={null}
      products={[
        {
          archivedAt: null,
          categoryId: null,
          createdAt: "2026-10-14T12:00:00.000Z",
          deletedAt: null,
          description: "Algodão",
          id: "0199c2d0-0000-7000-8000-000000000021",
          name: "Camiseta",
          organizationId: "org",
          status,
          updatedAt: "2026-10-14T12:00:00.000Z",
          version: 1,
          ...overrides,
        },
      ]}
      query=""
      status={status}
      syncStates={new Map()}
      total={1}
    />
  );
  const row = screen.getByRole("button", { name: "Editar Camiseta" });
  const [supportId = ""] = (row.getAttribute("aria-describedby") ?? "").split(
    " "
  );
  return document
    .getElementById(supportId)
    ?.textContent?.replaceAll("\u00a0", " ");
}

beforeEach(() => {
  state.hidden = false;
});
afterEach(cleanup);

describe("o preço de tabela na linha do produto", () => {
  describe.each(["active", "archived"] as const)("em %s", (status) => {
    it.each([false, true])("os quatro casos, sem conexão: %s", (isOffline) => {
      const cases: [ProductReadModel["variants"], string][] = [
        [priced("49.90"), "R$ 49,90 · Sem categoria · Algodão"],
        [
          priced("49.90", "79.90"),
          "R$ 49,90 a R$ 79,90 · Sem categoria · Algodão",
        ],
        [priced(null), "Sem preço · Sem categoria · Algodão"],
        [undefined, "Sem categoria · Algodão"],
      ];
      for (const [variants, text] of cases) {
        expect(
          drawRow({ status, ...(variants && { variants }) }, { isOffline })
        ).toBe(text);
        cleanup();
      }
    });
  });

  it("com os valores escondidos, nenhum algarismo do preço fica na linha nem no que ela diz ao leitor de tela", () => {
    state.hidden = true;
    const text = drawRow({ variants: priced("49.90", "79.90") });
    expect(text).toContain("R$ ••••");
    expect(
      document
        .querySelector("[id^=product-support-]")
        ?.getAttribute("aria-label")
    ).toBe("valor escondido a valor escondido · Sem categoria · Algodão");
    expect(document.body.innerHTML).not.toMatch(PRICE_DIGITS);
  });

  it("com os valores escondidos, 'Sem preço' continua: não é um valor", () => {
    state.hidden = true;
    expect(drawRow({ variants: priced(null) })).toBe(
      "Sem preço · Sem categoria · Algodão"
    );
  });
});
