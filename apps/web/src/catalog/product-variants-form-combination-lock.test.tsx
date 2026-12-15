// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  emptyConfigurationDraft,
  type VariantConfigurationDraft,
} from "./product-variants-model";

const readPlan = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { configureVariants } },
}));

const noop = () => undefined;

afterEach(async () => {
  // a focus the finished test scheduled (a 0 ms timer) must fire on its own DOM, not on the next test's
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
  cleanup();
  readPlan.mockReset();
  configureVariants.mockReset();
});

function show(draft: VariantConfigurationDraft) {
  return render(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantConfigurationForm
        configuration={{
          configured: false as const,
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

const colorSelect = () =>
  within(screen.getByRole("group", { name: "Combinação 1" })).getByRole(
    "combobox",
    { name: "Cor" }
  );

const isOff = (select: HTMLElement) =>
  select.hasAttribute("data-disabled") ||
  select.getAttribute("aria-disabled") === "true" ||
  select.hasAttribute("disabled");

const withColor = (valueLines: string): VariantConfigurationDraft => ({
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: valueLines },
  variants: [{ values: {} }],
});

describe("the select of a combination", () => {
  it("is on, ready to pick, when the option has values and nothing is saving", () => {
    show(withColor("Azul\nVerde"));

    expect(isOff(colorSelect())).toBe(false);
  });

  it("is off when the option has no value typed to pick from", () => {
    show(withColor(""));

    expect(isOff(colorSelect())).toBe(true);
  });

  it("goes off while the save is in flight, and the combination cannot change under it", async () => {
    configureVariants.mockReturnValue(new Promise(noop));
    show({
      ...withColor("Azul\nVerde"),
      variants: [{ values: { color: "Azul" } }],
    });
    expect(isOff(colorSelect())).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await screen.findByRole("button", { name: "Salvando…" });

    expect(configureVariants).toHaveBeenCalledTimes(1);
    expect(isOff(colorSelect())).toBe(true);
  });
});
