// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  configureVariants: vi.fn(),
  getVariants: vi.fn(),
  setVariantListPrice: vi.fn(),
  setVariantSku: vi.fn(),
}));

const connection = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  online: true,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: api,
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    connection.listeners.add(listener);
    return () => connection.listeners.delete(listener);
  };
  return {
    ...(await importOriginal<typeof import("../lib/browser-connection")>()),
    useConnectionOnline: () =>
      useSyncExternalStore(subscribe, () => connection.online),
  };
});

import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  type KeptVariants,
  KeptFieldsScope,
  keptWithFields,
} from "./kept-variant-fields";
import { ProductDialog, type ProductTab } from "./product-dialog";
import { productDraftOf } from "./product-form";

const OFFLINE_LINE = "Não dá para salvar agora.";
const NO_CHANGE_AFTER_SAVE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
const INCOMPLETE = "Escolha um valor em cada combinação.";
const PRICE_TYPED =
  "Salve o preço digitado antes de salvar as variantes: a configuração substitui a variante padrão.";

const NAME_FIELD = /^Nome do produto/;
const PRICE_FIELD = /^Preço de tabela ·/;
const SKU_FIELD = /^SKU ·/;
const VALUES_FIELD = /Valores de Cor/;
const ADD_ALL = /Adicionar todas as combinações/;
const CLEAR_SKU = 'Limpar SKU "ANTIGO" da variante padrão';

const product = {
  categoryId: null,
  description: null,
  id: "p1",
  name: "Jaqueta",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
} as ProductReadModel;

const unconfigured = (sku: string | null = null) =>
  ({
    configured: false,
    options: [],
    productId: product.id,
    productVersion: 1,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice: null,
        position: null,
        sku,
        values: [],
        version: 1,
      },
    ],
  }) as unknown as ProductVariantConfigurationReadModel;

const noop = () => undefined;
const keepFocus = () => true;

/** Keeps what is typed in the variant fields, as the page does: "Salvar variantes" reads it. */
function Keeper({ children }: { children: ReactNode }) {
  const [kept, setKept] = useState<KeptVariants | null>(null);
  const [keeper] = useState(() => ({
    forget: noop,
    keep: (...args: [string, "price" | "sku", KeptVariants["fields"]["sku"]]) =>
      setKept((current) =>
        keptWithFields(current, args[0], args[1], args[2] ?? {})
      ),
  }));
  return (
    <KeptFieldsScope value={{ ...keeper, fields: kept?.fields ?? {} }}>
      {children}
    </KeptFieldsScope>
  );
}

function setOnline(online: boolean) {
  act(() => {
    connection.online = online;
    for (const listener of connection.listeners) {
      listener();
    }
  });
}

async function openVariants({
  configuration = unconfigured(),
  onSubmit = noop as () => void,
  tab = "variantes" as ProductTab,
} = {}) {
  api.getVariants.mockResolvedValue(configuration);
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <Keeper>
        <ProductDialog
          categories={[]}
          categoryRefusal={0}
          draft={productDraftOf(product)}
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
          onSubmit={onSubmit}
          onTabChange={noop}
          onUnsentTabsChange={noop}
          onVariantsDraftChange={noop}
          open
          organizationId="o1"
          product={product}
          stockHref={null}
          tab={tab}
          variantsDraft={null}
        />
      </Keeper>
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  if (tab === "variantes") {
    await screen.findByRole("button", { name: "Salvar variantes" });
  }
  return user;
}

type User = Awaited<ReturnType<typeof openVariants>>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const field = (name: RegExp) =>
  screen.getByRole<HTMLInputElement>("textbox", { name });

const reasonOf = (name: string) =>
  (button(name).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

/** Off and still reachable, reading the line over the footer. */
function expectOffline(name: string, heard = OFFLINE_LINE) {
  expect(button(name).getAttribute("aria-disabled")).toBe("true");
  expect(button(name).disabled).toBe(false);
  expect(reasonOf(name)).toBe(heard);
  expect(screen.getByText(OFFLINE_LINE)).toBeTruthy();
}

async function tapAndPressEnter(user: User, name: string) {
  await user.click(button(name));
  button(name).focus();
  await user.keyboard("{Enter}");
}

async function buildCombination(user: User) {
  await user.click(screen.getByRole("checkbox", { name: "Cor" }));
  await user.type(field(VALUES_FIELD), "Azul");
  await user.click(screen.getByRole("button", { name: ADD_ALL }));
  await screen.findByText("Combinação 1");
}

const answer = () =>
  Promise.resolve({
    changed: true,
    configuration: unconfigured(),
    product,
  });

// the whole dialog in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  connection.online = true;
  api.configureVariants.mockImplementation(answer);
  api.setVariantListPrice.mockImplementation(answer);
  api.setVariantSku.mockImplementation(answer);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Variantes sem conexão", () => {
  it.each([
    {
      call: api.setVariantSku,
      input: SKU_FIELD,
      name: "Salvar SKU",
      sent: { sku: "JQ-1" },
      typed: "JQ-1",
    },
    {
      call: api.setVariantListPrice,
      input: PRICE_FIELD,
      name: "Salvar preço",
      sent: { listPrice: "25.00" },
      typed: "25",
    },
  ])(
    "$name não envia por toque nem Enter, e envia o digitado quando a conexão volta",
    async ({ call, input, name, sent, typed }) => {
      const user = await openVariants();
      await user.type(field(input), typed);
      setOnline(false);

      await tapAndPressEnter(user, name);
      await user.type(field(input), "{Enter}");

      expect(call).not.toHaveBeenCalled();
      expectOffline(name);
      expect(field(input).value).toBe(typed);

      setOnline(true);
      expect(button(name).getAttribute("aria-disabled")).toBeNull();
      expect(screen.queryByText(OFFLINE_LINE)).toBeNull();
      await user.click(button(name));

      expect(call).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining(sent)
      );
    }
  );

  it("Salvar variantes não envia, e envia as combinações quando a conexão volta", async () => {
    const user = await openVariants();
    await buildCombination(user);
    setOnline(false);

    await tapAndPressEnter(user, "Salvar variantes");

    expect(api.configureVariants).not.toHaveBeenCalled();
    expectOffline(
      "Salvar variantes",
      `${OFFLINE_LINE} ${NO_CHANGE_AFTER_SAVE}`
    );

    setOnline(true);
    await user.click(button("Salvar variantes"));

    expect(api.configureVariants).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        options: [{ name: "color", values: ["Azul"] }],
        variants: [{ values: { color: "Azul" } }],
      })
    );
  });

  it("a falta de conexão vem antes dos outros motivos de Salvar variantes, que voltam com ela", async () => {
    const user = await openVariants();
    await user.type(field(PRICE_FIELD), "25");
    await user.click(screen.getByRole("checkbox", { name: "Cor" }));
    await user.type(field(VALUES_FIELD), "Azul");
    await user.click(button("Adicionar combinação"));
    expect(reasonOf("Salvar variantes")).toBe(
      `${PRICE_TYPED} ${NO_CHANGE_AFTER_SAVE}`
    );

    setOnline(false);
    expectOffline(
      "Salvar variantes",
      `${OFFLINE_LINE} ${NO_CHANGE_AFTER_SAVE}`
    );
    expect(screen.queryByText(PRICE_TYPED)).toBeNull();
    expect(screen.queryByText(INCOMPLETE)).toBeNull();

    setOnline(true);
    expect(reasonOf("Salvar variantes")).toBe(
      `${PRICE_TYPED} ${NO_CHANGE_AFTER_SAVE}`
    );
  });

  it("Limpar SKU não envia, e limpa quando a conexão volta", async () => {
    const user = await openVariants({ configuration: unconfigured("ANTIGO") });
    await user.click(screen.getByRole("checkbox", { name: "Cor" }));
    setOnline(false);

    await tapAndPressEnter(user, CLEAR_SKU);

    expect(api.setVariantSku).not.toHaveBeenCalled();
    expectOffline(CLEAR_SKU);

    setOnline(true);
    await user.click(button(CLEAR_SKU));

    expect(api.setVariantSku).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sku: "", variantId: "v0" })
    );
  });

  it("sem cópia no aparelho, a aba Dados também não envia, e o aviso diz que está sem conexão", async () => {
    const onSubmit = vi.fn();
    const user = await openVariants({ onSubmit, tab: "dados" });
    setOnline(false);

    await tapAndPressEnter(user, "Salvar alterações");
    await user.type(field(NAME_FIELD), "{Enter}");

    expect(onSubmit).not.toHaveBeenCalled();
    expectOffline("Salvar alterações");
    expect(screen.getByText("Sem conexão.")).toBeTruthy();
  });

  it("sem cópia no aparelho, a aba Imagens sem nada a salvar não ganha a faixa nem a linha", async () => {
    api.getVariants.mockReturnValue(new Promise(() => undefined));
    await openVariants({ tab: "imagens" });
    setOnline(false);

    expect(screen.queryByText(OFFLINE_LINE)).toBeNull();
    expect(screen.queryByText("Sem conexão.")).toBeNull();
  });
});
