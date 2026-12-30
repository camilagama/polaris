// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import { emptyConfigurationDraft } from "./product-variants-model";

const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { configureVariants },
  },
}));

const HINT =
  "Um valor por linha. Maiúsculas e minúsculas ficam como você digitar.";
const notice = (line: string) =>
  `“${line}” vai virar um valor só. Para serem valores separados, escreva um em cada linha.`;

const ADD_ALL = /^Adicionar todas as combinações/;

const noop = () => undefined;

afterEach(() => {
  cleanup();
  configureVariants.mockReset();
});

function show() {
  return render(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantConfigurationForm
        configuration={{
          configured: false,
          options: [],
          productVersion: 1,
          variants: [
            {
              id: "v1",
              isDefault: true,
              listPrice: null,
              position: null,
              sku: null,
              values: [],
            },
          ],
        }}
        draft={{ ...emptyConfigurationDraft, selectedOptions: ["size"] }}
        onConfigured={noop}
        onConflict={noop}
        onDraftChange={noop}
        onSkuCleared={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const field = () => screen.getByRole("textbox", { name: "Valores de Tamanho" });
const type = (text: string) =>
  fireEvent.change(field(), { target: { value: text } });
const description = () =>
  (field().getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

describe("o aviso de vários valores na mesma linha", () => {
  it("entra no lugar da dica, como descrição do campo", () => {
    show();
    expect(description()).toBe(HINT);

    type("P, M, G");

    expect(description()).toBe(notice("P, M, G"));
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("não é erro nem região anunciada a cada tecla", () => {
    show();
    type("P, M, G");

    const text = screen.getByText(notice("P, M, G"));
    expect(text.closest("[aria-live], [role=alert], [role=status]")).toBeNull();
    expect(text.className).not.toContain("destructive");
    expect(field().getAttribute("aria-invalid")).toBeNull();
  });

  it("deixa a linha comprida citada quebrar dentro do campo", () => {
    show();
    type(`P,${"G".repeat(70)}`);

    const text = screen.getByText(notice(`P,${"G".repeat(70)}`));
    expect(text.closest('[data-slot="field"]')?.classList).toContain(
      "[overflow-wrap:anywhere]"
    );
  });

  it("sai quando a linha é corrigida", () => {
    show();
    type("P, M, G");
    expect(description()).toBe(notice("P, M, G"));

    type("P\nM\nG");

    expect(description()).toBe(HINT);
  });

  it("convive com o erro do campo, que segue como antes", () => {
    show();
    type("P, M\np, m");

    expect(description()).toBe(
      `Remova valores repetidos nesta opção. ${notice("P, M")}`
    );
    expect(field().getAttribute("aria-invalid")).toBe("true");
  });

  it("não bloqueia: cria e envia a linha como um valor só", async () => {
    configureVariants.mockReturnValue(new Promise(noop));
    show();
    type("P, M, G");

    fireEvent.click(screen.getByRole("button", { name: ADD_ALL }));
    const save = screen.getByRole("button", { name: "Salvar variantes" });
    await waitFor(() => expect(save.getAttribute("aria-disabled")).toBeNull());
    expect(screen.getByText(notice("P, M, G"))).toBeTruthy();
    fireEvent.click(save);

    await waitFor(() => expect(configureVariants).toHaveBeenCalledTimes(1));
    expect(configureVariants.mock.calls[0]?.[0]).toMatchObject({
      options: [{ name: "size", values: ["P, M, G"] }],
      variants: [{ values: { size: "P, M, G" } }],
    });
  });
});
