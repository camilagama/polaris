// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  emptyConfigurationDraft,
  MAX_VARIANTS,
  type VariantConfigurationDraft,
} from "./product-variants-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const ADD = { name: "Adicionar combinação" };
const REMOVE = { name: /^Remover/ };

const withColors = (values: string[]): VariantConfigurationDraft => ({
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: {
    ...emptyConfigurationDraft.valueLines,
    color: values.join("\n"),
  },
  variants: values.map((value) => ({ values: { color: value } })),
});

const form = (draft: VariantConfigurationDraft) => (
  <StaticOrganizationProvider
    organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
  >
    <ProductVariantConfigurationForm
      configuration={{
        configured: false,
        options: [],
        productVersion: 1,
        variants: [],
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

function liveRegion(container: HTMLElement): HTMLElement {
  const regions = container.querySelectorAll<HTMLElement>("[aria-live]");
  expect(regions).toHaveLength(1);
  const region = regions[0] as HTMLElement;
  expect(region.getAttribute("aria-atomic")).toBe("true");
  return region;
}

function spokenText(node: Node): string {
  if (
    node instanceof HTMLElement &&
    node.getAttribute("aria-hidden") === "true"
  ) {
    return "";
  }
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  return [...node.childNodes].map(spokenText).join("");
}

function visibleText(node: Node): string {
  if (node instanceof HTMLElement && node.classList.contains("sr-only")) {
    return "";
  }
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  return [...node.childNodes].map(visibleText).join("");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o contador de combinações", () => {
  it("lê 'N de limite combinações' e mostra N/limite, sem dizer duas vezes", () => {
    const { container } = render(form(withColors(["Azul", "Verde", "Rosa"])));
    const region = liveRegion(container);
    expect(spokenText(region)).toBe(`3 de ${MAX_VARIANTS} combinações`);
    expect(visibleText(region)).toBe(`3/${MAX_VARIANTS}`);
  });

  it("lê '1 de limite combinações' com uma só", () => {
    const { container } = render(form(withColors(["Azul"])));
    expect(spokenText(liveRegion(container))).toBe(
      `1 de ${MAX_VARIANTS} combinações`
    );
  });

  it("segue na árvore, a mesma região, com nenhuma combinação", () => {
    const { container } = render(form(withColors([])));
    expect(spokenText(liveRegion(container))).toBe(
      `0 de ${MAX_VARIANTS} combinações`
    );
  });

  it("muda ao remover e ao adicionar, na mesma região", () => {
    const { container } = render(form(withColors(["Azul", "Verde", "Rosa"])));
    const region = liveRegion(container);
    act(() => {
      fireEvent.click(screen.getAllByRole("button", REMOVE)[0] as HTMLElement);
    });
    act(() => {
      vi.runAllTimers();
    });
    expect(liveRegion(container)).toBe(region);
    expect(spokenText(region)).toBe(`2 de ${MAX_VARIANTS} combinações`);
    expect(visibleText(region)).toBe(`2/${MAX_VARIANTS}`);
    act(() => {
      fireEvent.click(screen.getByRole("button", ADD));
    });
    act(() => {
      vi.runAllTimers();
    });
    expect(liveRegion(container)).toBe(region);
    expect(spokenText(region)).toBe(`3 de ${MAX_VARIANTS} combinações`);
    expect(visibleText(region)).toBe(`3/${MAX_VARIANTS}`);
  });
});
