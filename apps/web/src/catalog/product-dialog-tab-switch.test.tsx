// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductDialog, type ProductTab } from "./product-dialog";
import { productDraftOf } from "./product-form";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { getVariants: () => new Promise(() => undefined) },
  },
}));
vi.mock("./product-media-panel", () => ({
  ProductMediaPanel: () => <input aria-label="Legenda da foto" />,
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

afterEach(cleanup);

const NAME_FIELD = /Nome do produto/;

const product = {
  categoryId: null,
  description: null,
  id: "p1",
  name: "Camiseta",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
} as ProductReadModel;

const noop = () => undefined;
const keepFocus = () => true;

interface Case {
  name?: string;
  status?: ProductReadModel["status"];
  tab?: ProductTab;
}

/** The dialog with the tab held as the page holds it. */
function Harness({
  name = product.name,
  status = "active",
  tab: first = "dados",
}: Case) {
  const [tab, setTab] = useState<ProductTab>(first);
  return (
    <ProductDialog
      categories={[]}
      categoryRefusal={0}
      draft={{ ...productDraftOf(product), name }}
      error={null}
      feedbackRef={null}
      finalFocus={keepFocus}
      focusVariantId={null}
      isOffline={false}
      isPending={false}
      notice={null}
      onCancel={noop}
      onChange={noop}
      onClosed={noop}
      onDismiss={noop}
      onProductUpdated={noop}
      onSubmit={noop}
      onTabChange={setTab}
      onUnsentTabsChange={noop}
      onVariantsDraftChange={noop}
      open
      organizationId="o1"
      product={{ ...product, status }}
      stockHref={null}
      tab={tab}
      variantsDraft={null}
    />
  );
}

function renderDialog(props: Case) {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <Harness {...props} />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const tab = (name: string) => screen.getByRole("tab", { name });
const selected = (name: string) => tab(name).getAttribute("aria-selected");

describe("as abas de um produto", () => {
  it("o que foi digitado em Imagens continua depois de passar por Dados", async () => {
    const user = renderDialog({ tab: "imagens" });
    await user.type(screen.getByLabelText("Legenda da foto"), "frente");

    await user.click(tab("Dados"));
    await user.click(tab("Imagens"));

    expect(
      screen.getByLabelText<HTMLInputElement>("Legenda da foto").value
    ).toBe("frente");
  });

  it("um produto arquivado não oferece Imagens", () => {
    renderDialog({ status: "archived" });

    expect(tab("Variantes")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Imagens" })).toBeNull();
  });
});

describe("salvar com o nome apagado", () => {
  it("antes de tentar salvar, nenhuma aba mostra erro", () => {
    renderDialog({ name: "" });

    expect(tab("Dados")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Dados (com erro)" })).toBeNull();
  });

  it("a partir de Variantes, abre Dados, marca só essa aba e leva o foco ao nome", async () => {
    const user = renderDialog({ name: "", tab: "variantes" });

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(selected("Dados (com erro)")).toBe("true");
    expect(tab("Variantes")).toBeTruthy();
    expect(tab("Imagens")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("textbox", { name: NAME_FIELD })
      )
    );
  });
});
