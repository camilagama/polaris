// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { PendingProduct } from "../offline/product-create";
import { ProductList } from "./product-list";

const NAME = "Jaqueta";

const product = (status: "active" | "archived"): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: NAME,
  organizationId: "org",
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const unconfirmed = (state: PendingProduct["state"]) =>
  new Map<string, PendingProduct>([
    [
      product("active").id,
      {
        code: null,
        commandId: "00000000-0000-4000-8000-000000000001",
        productId: product("active").id,
        state,
        variantId: "00000000-0000-4000-8000-000000000002",
      },
    ],
  ]);

const noop = () => undefined;

function renderList(props: Partial<ComponentProps<typeof ProductList>> = {}) {
  const status = props.status ?? "active";
  render(
    <ProductList
      categories={[]}
      count=""
      isLoading={false}
      isOffline={false}
      onArchive={noop}
      onDelete={noop}
      onEdit={noop}
      onManageMedia={noop}
      onManageVariants={noop}
      onRestore={noop}
      pendingAction={null}
      products={[product(status)]}
      query=""
      status={status}
      syncStates={new Map()}
      total={1}
      {...props}
    />
  );
}

async function openMenu() {
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: `Mais ações para ${NAME}` }));
}

const isOff = (item: string) =>
  screen.getByRole("menuitem", { name: item }).getAttribute("aria-disabled") ===
  "true";

afterEach(cleanup);

describe("o menu de um produto travado", () => {
  it("sem conexão, Variantes, Imagens e Arquivar ficam desligados", async () => {
    renderList({ isOffline: true });
    await openMenu();

    expect(isOff("Variantes")).toBe(true);
    expect(isOff("Imagens")).toBe(true);
    expect(isOff("Arquivar")).toBe(true);
  });

  it("produto ainda não enviado: Variantes, Imagens e Arquivar desligados", async () => {
    renderList({ syncStates: unconfirmed("pending") });
    await openMenu();

    expect(isOff("Variantes")).toBe(true);
    expect(isOff("Imagens")).toBe(true);
    expect(isOff("Arquivar")).toBe(true);
  });

  it("arquivado e sem conexão: Restaurar fica desligado", async () => {
    renderList({ isOffline: true, status: "archived" });
    await openMenu();

    expect(isOff("Restaurar")).toBe(true);
  });

  it("o produto arquivado não oferece Imagens", async () => {
    renderList({ status: "archived" });
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Variantes" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Imagens" })).toBeNull();
  });
});

describe("o que a linha de um produto travado diz", () => {
  it.each(["pending", "sending"] as const)(
    "envio em %s: não manda resolver em Pendências",
    (state) => {
      renderList({ syncStates: unconfirmed(state) });

      expect(
        screen.queryByRole("link", { name: "Resolver em Pendências" })
      ).toBeNull();
    }
  );

  it("a conexão cai enquanto arquiva: a linha diz o que faz, sem repetir o aviso de conexão da tela", () => {
    renderList({
      isOffline: true,
      pendingAction: `archive:${product("active").id}`,
    });

    expect(screen.getByText("Arquivando…")).toBeTruthy();
    expect(screen.queryByText("Disponível quando houver conexão.")).toBeNull();
  });
});
