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
  type VariantConfigurationDraft,
  emptyConfigurationDraft,
} from "./product-variants-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const ADD = { name: "Adicionar combinação" };
const REMOVE = { name: /^Remover/ };

const withColors = (
  color: string,
  values: string[]
): VariantConfigurationDraft => ({
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color },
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

function removeAt(index: number) {
  const button = screen.getAllByRole("button", REMOVE)[index];
  if (!button) {
    throw new Error(`sem Remover na posição ${index}`);
  }
  button.focus();
  act(() => {
    fireEvent.click(button);
  });
  // o navegador solta o foco de um controle que sai da página; o happy-dom não
  if (!button.isConnected && document.activeElement === button) {
    button.blur();
  }
  act(() => {
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o foco depois de remover uma combinação", () => {
  it("vai a Adicionar combinação ao remover a última", () => {
    render(form(withColors("Azul\nVerde", ["Azul", "Verde"])));
    removeAt(1);
    expect(document.activeElement).toBe(screen.getByRole("button", ADD));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("vai a Adicionar combinação ao remover a do meio", () => {
    render(form(withColors("Azul\nVerde\nRosa", ["Azul", "Verde", "Rosa"])));
    removeAt(1);
    expect(document.activeElement).toBe(screen.getByRole("button", ADD));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("vai a Adicionar combinação ao remover a única", () => {
    render(form(withColors("Azul", ["Azul"])));
    removeAt(0);
    expect(document.activeElement).toBe(screen.getByRole("button", ADD));
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("tira o foco do Remover que ocupou o lugar, para um segundo Enter não apagar outra", () => {
    render(form(withColors("Azul\nVerde\nRosa", ["Azul", "Verde", "Rosa"])));
    removeAt(0);
    const removes = screen.getAllByRole("button", REMOVE);
    expect(removes).toHaveLength(2);
    expect(removes).not.toContain(document.activeElement);
    for (const row of screen.getAllByRole("listitem")) {
      expect(row.contains(document.activeElement)).toBe(false);
    }
  });

  it("vai ao botão mesmo com a adição impedida, e o motivo continua ligado", () => {
    render(form(withColors("", ["Azul", "Verde"])));
    const add = screen.getByRole("button", ADD);
    expect(add.getAttribute("aria-disabled")).toBe("true");
    removeAt(0);
    expect(document.activeElement).toBe(add);
    const reasonId = add.getAttribute("aria-describedby");
    expect(reasonId).not.toBeNull();
    expect(document.getElementById(reasonId ?? "")).not.toBeNull();
  });

  it("Adicionar combinação continua levando o foco ao primeiro campo da linha nova", () => {
    render(form(withColors("Azul\nVerde", ["Azul", "Verde"])));
    removeAt(0);
    act(() => {
      fireEvent.click(screen.getByRole("button", ADD));
    });
    act(() => {
      vi.runAllTimers();
    });
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[1]?.contains(document.activeElement)).toBe(true);
    expect(rows[0]?.contains(document.activeElement)).toBe(false);
  });
});
