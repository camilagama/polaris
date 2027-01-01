// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { type KeptFields, KeptFieldsScope } from "./kept-variant-fields";
import { PRODUCT_OFFLINE_REASON_ID } from "./product-variant-parts";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  emptyConfigurationDraft,
  MAX_VARIANTS,
  type VariantConfigurationDraft,
} from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const api = vi.hoisted(() => ({
  configureVariants: vi.fn(),
  getVariants: vi.fn(),
  readPlan: vi.fn(),
}));

const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: api.readPlan },
    product: {
      configureVariants: api.configureVariants,
      getVariants: api.getVariants,
    },
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const SENTENCE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
const SAVE = { name: "Salvar variantes" };
const ADD_ALL = { name: /^Adicionar todas as combinações/ };

const noop = () => undefined;
const never = () => new Promise<never>(noop);

const defaultVariant = (sku: string | null) => ({
  id: "v0",
  isDefault: true,
  listPrice: null,
  position: null,
  sku,
  values: [],
  version: 1,
});

const colorDraft = (
  lines: string,
  variants: VariantConfigurationDraft["variants"] = []
): VariantConfigurationDraft => ({
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: lines },
  variants,
});

const ready = colorDraft("Azul", [{ values: { color: "Azul" } }]);

// two options, so that the rows pass the limit and no option has more values than it takes
const tooManyRows = Array.from({ length: MAX_VARIANTS + 1 }, (_, index) => ({
  values: {
    color: `Azul${Math.floor(index / 2)}`,
    size: index % 2 ? "M" : "P",
  },
}));
const tooMany: VariantConfigurationDraft = {
  selectedOptions: ["color", "size"],
  valueLines: {
    ...emptyConfigurationDraft.valueLines,
    color: [...new Set(tooManyRows.map((row) => row.values.color))].join("\n"),
    size: "P\nM",
  },
  variants: tooManyRows,
};

interface FormCase {
  billingSelfService?: boolean;
  draft?: VariantConfigurationDraft;
  kept?: KeptFields;
  sku?: string | null;
}

function formOf({
  billingSelfService = false,
  draft = ready,
  kept = {},
  sku = null,
}: FormCase) {
  return (
    <StaticOrganizationProvider
      billingSelfService={billingSelfService}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <KeptFieldsScope value={{ fields: kept, forget: noop, keep: noop }}>
        <ProductVariantConfigurationForm
          configuration={{
            configured: false,
            options: [],
            productId: "p1",
            productVersion: 1,
            variants: [defaultVariant(sku)],
          }}
          draft={draft}
          onConfigured={noop}
          onConflict={noop}
          onDraftChange={noop}
          onSkuCleared={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
        />
      </KeptFieldsScope>
    </StaticOrganizationProvider>
  );
}

const show = (input: FormCase = {}) => render(formOf(input));

const save = () => screen.getByRole<HTMLButtonElement>("button", SAVE);
const pointedIds = () =>
  (save().getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter((id) => id !== "");

/** What a screen reader hears after the button's name; it fails when a pointed element is not on screen. */
function heard() {
  return pointedIds()
    .map((id) => {
      const element = document.getElementById(id);
      expect(element, `#${id}`).not.toBeNull();
      return element?.textContent;
    })
    .join(" ");
}

afterEach(async () => {
  // a focus the finished test scheduled (`focusLater`, a 0 ms timer) must fire on its own DOM
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
  cleanup();
  connection.online = true;
  api.configureVariants.mockReset();
  api.getVariants.mockReset();
  api.readPlan.mockReset();
});

const states: (FormCase & { name: string; reason: string | null })[] = [
  { name: "salvar liberado", reason: null },
  {
    draft: emptyConfigurationDraft,
    name: "nenhuma opção",
    reason: "Marque ao menos uma opção para começar.",
  },
  {
    draft: colorDraft(""),
    name: "valor faltando",
    reason: "Preencha os valores de cada opção para adicionar combinações.",
  },
  {
    draft: colorDraft("Azul\nazul", [{ values: { color: "Azul" } }]),
    name: "valor repetido",
    reason: "Remova valores repetidos nesta opção.",
  },
  {
    draft: colorDraft("Azul"),
    name: "nenhuma combinação",
    reason: "Nenhuma combinação adicionada.",
  },
  {
    draft: colorDraft("Azul", [
      { values: { color: "Azul" } },
      { values: { color: "Azul" } },
    ]),
    name: "combinação repetida",
    reason: "Cada combinação precisa ser única.",
  },
  {
    draft: colorDraft("Azul", [{ values: {} }]),
    name: "combinação incompleta",
    reason: "Escolha um valor em cada combinação.",
  },
  {
    draft: tooMany,
    name: "acima do limite",
    reason: "O limite é de 50 combinações por produto.",
  },
  {
    name: "SKU salvo na variante padrão",
    reason:
      "Limpe o SKU da variante padrão antes de configurar opções: a configuração a substitui.",
    sku: "ABC-1",
  },
  {
    kept: { sku: { v0: { base: "", text: "NOVO" } } },
    name: "SKU digitado na variante padrão",
    reason:
      "Apague o SKU digitado antes de salvar as variantes: a configuração substitui a variante padrão.",
  },
];

describe("a frase antes de Salvar variantes", () => {
  it.each(states)(
    "$name: a frase exata vem logo antes da linha dos botões",
    (state) => {
      show(state);
      const sentence = screen.getByText(SENTENCE);
      const buttons = sentence.nextElementSibling;
      expect(buttons?.contains(screen.getByRole("button", ADD_ALL))).toBe(true);
      expect(buttons?.contains(save())).toBe(true);
    }
  );

  it.each(states)(
    "$name: Salvar variantes a descreve, depois do motivo quando há um",
    (state) => {
      show(state);
      const sentence = screen.getByText(SENTENCE);
      expect(pointedIds().at(-1)).toBe(sentence.id);
      expect(heard()).toBe(
        state.reason === null ? SENTENCE : `${state.reason} ${SENTENCE}`
      );
      expect(save().getAttribute("aria-disabled")).toBe(
        state.reason === null ? null : "true"
      );
    }
  );

  it.each([
    { draft: ready, name: "salvar liberado" },
    {
      draft: emptyConfigurationDraft,
      name: "botão desligado por outro motivo",
    },
  ])(
    "sem conexão ($name): o motivo da falta de conexão vem antes da frase",
    ({ draft }) => {
      connection.online = false;
      show({ draft });
      const sentence = screen.getByText(SENTENCE);
      // the line of the offline reason is the dialog's, outside this form
      expect(pointedIds()).toEqual([PRODUCT_OFFLINE_REASON_ID, sentence.id]);
    }
  );

  it("durante o envio a frase fica na tela e o botão não tem descrição", async () => {
    api.configureVariants.mockReturnValue(never());
    show();
    fireEvent.click(save());
    const saving = await screen.findByRole("button", { name: "Salvando…" });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    expect(saving.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.getByText(SENTENCE)).toBeTruthy();
  });

  it("a conexão que cai durante o envio não dá descrição ao botão", async () => {
    api.configureVariants.mockReturnValue(never());
    const view = show();
    fireEvent.click(save());
    const saving = await screen.findByRole("button", { name: "Salvando…" });

    connection.online = false;
    view.rerender(formOf({}));

    expect(saving.hasAttribute("aria-describedby")).toBe(false);
  });

  it("durante a leitura do plano o botão desligado não tem descrição, e a frase volta depois", async () => {
    let answer: (plan: null) => void = noop;
    api.readPlan.mockReturnValue(
      new Promise<null>((resolve) => {
        answer = resolve;
      })
    );
    show({ billingSelfService: true, draft: colorDraft("Azul") });
    fireEvent.click(screen.getByRole("button", ADD_ALL));
    expect(save().disabled).toBe(true);
    expect(save().hasAttribute("aria-describedby")).toBe(false);
    expect(screen.getByText(SENTENCE)).toBeTruthy();

    await act(async () => {
      answer(null);
      await Promise.resolve();
    });

    expect(heard()).toBe(SENTENCE);
  });

  it("depois da recusa do servidor a frase continua descrevendo o botão", async () => {
    api.configureVariants.mockRejectedValue(new Error("recusado"));
    show();
    fireEvent.click(save());
    await screen.findByRole("alert");
    await screen.findByRole("button", SAVE);
    expect(heard()).toBe(SENTENCE);
  });

  it("com a grade já configurada a frase não aparece", async () => {
    api.getVariants.mockResolvedValue({
      configured: true,
      options: [],
      productVersion: 3,
      variants: [
        {
          id: "v1",
          isDefault: false,
          listPrice: "50.00",
          sku: "CAM-1",
          values: [{ optionName: "color", optionValueName: "Azul" }],
          version: 1,
        },
      ],
    } as unknown as ProductVariantConfigurationReadModel);
    render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductVariantsPanel
          configurationDraft={null}
          focusVariantId={null}
          onConfigurationDraftChange={noop}
          onProductUpdated={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    await screen.findByRole("region", { name: "Variantes cadastradas" });
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByText(SENTENCE, { exact: false })).toBeNull();
  });
});
