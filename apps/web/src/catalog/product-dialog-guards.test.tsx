// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductDialog } from "./product-dialog";
import { emptyDraft, productDraftOf } from "./product-form";

vi.mock("../lib/orpc", () => ({ orpcClient: { product: {} } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

afterEach(cleanup);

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
  isNew?: boolean;
  isOffline?: boolean;
  isPending?: boolean;
}

function renderDialog({
  isNew = false,
  isOffline = false,
  isPending = false,
}: Case) {
  const spies = {
    onCancel: vi.fn(),
    onDismiss: vi.fn(),
    onSubmit: vi.fn(),
  };
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductDialog
        categories={[]}
        categoryRefusal={0}
        draft={
          isNew
            ? { ...emptyDraft, name: "Caneca", listPrice: "10,00" }
            : productDraftOf(product)
        }
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        focusVariantId={null}
        isOffline={isOffline}
        isPending={isPending}
        notice={null}
        onCancel={spies.onCancel}
        onChange={noop}
        onClosed={noop}
        onDismiss={spies.onDismiss}
        onProductUpdated={noop}
        onSubmit={spies.onSubmit}
        onTabChange={noop}
        onUnsentTabsChange={noop}
        onVariantsDraftChange={noop}
        open
        organizationId="o1"
        product={isNew ? null : product}
        stockHref={null}
        tab="dados"
        variantsDraft={null}
      />
    </StaticOrganizationProvider>
  );
  return { ...spies, user: userEvent.setup() };
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const TRY_NOW = "Tentar agora";

describe("editar um produto sem conexão", () => {
  it("o botão de salvar diz que está desligado, lê o motivo e não envia", async () => {
    const { onSubmit, user } = renderDialog({ isOffline: true });
    const save = button("Salvar alterações");

    expect(save.getAttribute("aria-disabled")).toBe("true");
    const reason = save.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toBe(
      "Não dá para salvar agora."
    );

    await user.click(save);

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("o aviso oferece 'Tentar agora' na edição, não no produto novo, que é guardado no aparelho", () => {
    renderDialog({ isOffline: true });
    expect(button(TRY_NOW)).toBeTruthy();
    cleanup();

    renderDialog({ isNew: true, isOffline: true });

    expect(screen.getByText("Sem conexão.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: TRY_NOW })).toBeNull();
  });
});

describe("com um salvamento a caminho", () => {
  it("'Salvando…' e 'Cancelar' ficam desligados: nada é enviado de novo nem descartado", async () => {
    const { onCancel, onSubmit, user } = renderDialog({ isPending: true });

    expect(button("Salvando…").disabled).toBe(true);
    expect(button("Cancelar").disabled).toBe(true);
    await user.click(button("Salvando…"));
    await user.click(button("Cancelar"));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("Esc não fecha o diálogo", async () => {
    const { onDismiss, user } = renderDialog({ isPending: true });

    await user.keyboard("{Escape}");

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("sem salvamento, o mesmo Esc fecha", async () => {
    const { onDismiss, user } = renderDialog({});

    await user.keyboard("{Escape}");

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("o toque no véu", () => {
  it("não fecha o diálogo do produto", async () => {
    const { onDismiss, user } = renderDialog({});
    const veil = document.querySelector('[data-slot="dialog-overlay"]');

    await user.click(veil as Element);

    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
