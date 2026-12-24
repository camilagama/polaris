// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { LIMIT_ASK_OWNER } from "../subscription/limit-help-model";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  emptyConfigurationDraft,
  MAX_VARIANTS,
  overCapMessage,
  VARIANT_LIMIT_REACHED,
  type VariantConfigurationDraft,
} from "./product-variants-model";

const readPlan = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { configureVariants } },
}));

const noop = () => undefined;
const ADD_ALL = /^Adicionar todas as combinações/;
const PRO_LINK = "Conhecer o Pro";

const colors = (lines: string): VariantConfigurationDraft => ({
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: lines },
});

/** A Free store with `used` of 50 variants: with 49 the warning that the limit is close is on screen. */
const plan = (used: number) => ({
  limits: { variants: 50 },
  state: "free",
  usage: { variants: used },
});

function show(
  draft: VariantConfigurationDraft,
  role: "member" | "owner" = "owner"
) {
  return render(
    <StaticOrganizationProvider
      billingSelfService={true}
      organization={{ id: "o1", name: "Loja", role, timezone: "UTC" }}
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
        draft={draft}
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

const addAll = () => screen.getByRole("button", { name: ADD_ALL });
const row = (number: number) =>
  screen.queryByRole("group", { name: `Combinação ${number}` });
const tap = (button: HTMLElement) =>
  act(() => {
    fireEvent.click(button);
    return Promise.resolve();
  });

afterEach(async () => {
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
  cleanup();
  planRead.clear();
  vi.restoreAllMocks();
  readPlan.mockReset();
  configureVariants.mockReset();
});

describe("Adicionar todas as combinações e a leitura do plano", () => {
  it("quem não administra o plano recebe as combinações sem esperar leitura nenhuma", async () => {
    readPlan.mockReturnValue(new Promise(noop));
    show(colors("Azul\nVerde"), "member");

    await tap(addAll());

    expect(row(2)).not.toBeNull();
    expect(readPlan).not.toHaveBeenCalled();
  });

  it("leitura que não responde vence em 5 s e as combinações entram", async () => {
    const deadline = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(deadline.signal);
    readPlan.mockImplementation(
      (_input: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("timeout"))
          );
        })
    );
    show(colors("Azul\nVerde"));
    await tap(addAll());
    expect(row(1)).toBeNull();

    await act(() => {
      deadline.abort();
      return Promise.resolve();
    });

    expect(timeout).toHaveBeenCalledWith(5000);
    expect(row(2)).not.toBeNull();
  });

  it("um segundo toque durante a leitura não pede o plano de novo", async () => {
    readPlan.mockReturnValue(new Promise(noop));
    show(colors("Azul\nVerde"));
    // the read of the warning that the limit is close, made on opening
    const onOpen = readPlan.mock.calls.length;

    await tap(addAll());
    await tap(addAll());

    expect(readPlan.mock.calls.length - onOpen).toBe(1);
  });

  it("o aviso de que não cabe sai quando o toque seguinte consegue adicionar", async () => {
    const refusal = overCapMessage(3, { max: 2, source: "plan" });
    readPlan.mockResolvedValue(plan(49));
    show(colors("Azul\nVerde\nPreta"));
    await tap(addAll());
    expect(screen.getByText(refusal, { exact: false })).toBeTruthy();

    readPlan.mockResolvedValue(plan(0));
    await tap(addAll());

    expect(row(3)).not.toBeNull();
    expect(screen.queryByText(refusal, { exact: false })).toBeNull();
  });

  it("acima do limite do produto, não manda falar com o dono sobre o plano", async () => {
    const lines = (prefix: string) =>
      Array.from({ length: 8 }, (_, index) => `${prefix}${index}`).join("\n");
    show(
      {
        ...emptyConfigurationDraft,
        selectedOptions: ["color", "size"],
        valueLines: {
          ...emptyConfigurationDraft.valueLines,
          color: lines("cor"),
          size: lines("t"),
        },
      },
      "member"
    );

    await tap(addAll());

    expect(
      screen.getByText(
        overCapMessage(64, { max: MAX_VARIANTS, source: "product" }),
        {
          exact: false,
        }
      )
    ).toBeTruthy();
    expect(screen.queryByText(LIMIT_ASK_OWNER)).toBeNull();
  });
});

describe("o convite para o Pro aparece uma vez só", () => {
  it("quando a geração é recusada pelo plano, o aviso de quase no limite sai", async () => {
    readPlan.mockResolvedValue(plan(49));
    show(colors("Azul\nVerde\nPreta"));
    expect(await screen.findAllByText(PRO_LINK)).toHaveLength(1);

    await tap(addAll());

    const refusal = screen.getByText(
      overCapMessage(3, { max: 2, source: "plan" }),
      { exact: false }
    );
    expect(within(refusal).getByText(PRO_LINK)).toBeTruthy();
    expect(screen.getAllByText(PRO_LINK)).toHaveLength(1);
  });

  it("quando o salvar é recusado pelo plano, o aviso de quase no limite sai", async () => {
    readPlan.mockResolvedValue(plan(49));
    configureVariants.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "entitlement_limit_reached" },
      defined: true,
      message: "x",
    });
    show({
      ...colors("Azul"),
      variants: [{ values: { color: "Azul" } }],
    });
    expect(await screen.findAllByText(PRO_LINK)).toHaveLength(1);

    await tap(screen.getByRole("button", { name: "Salvar variantes" }));

    const refusal = screen.getByText(VARIANT_LIMIT_REACHED, { exact: false });
    expect(within(refusal).getByText(PRO_LINK)).toBeTruthy();
    expect(screen.getAllByText(PRO_LINK)).toHaveLength(1);
  });
});
