// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { category: { list: (input: unknown) => list(input) } },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

const STATUS_LINE = "[data-status-line]";

beforeEach(() => {
  list.mockImplementation(() => Promise.resolve({ categories: [] }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <TabPanelScope>
        <CategoriesPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
}

function statusLine(container: HTMLElement) {
  const line = container.querySelector(STATUS_LINE);
  if (!line) {
    throw new Error("a linha do filtro não está na tela");
  }
  return line;
}

describe("a linha do filtro de Categorias acompanha a moldura da lista", () => {
  it("tem a largura da lista, e o botão fica no fim dela", async () => {
    const { container } = renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const line = statusLine(container);
    expect(line.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    const button = screen.getByRole("button", { name: "Nova categoria" });
    expect(line.contains(button)).toBe(true);
    expect(button.classList.contains("ml-auto")).toBe(true);
    expect(line.lastElementChild).toBe(button);
  });

  it("mantém os nomes e a ordem do filtro, da dica e do botão", async () => {
    const { container } = renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    const names = [...statusLine(container).querySelectorAll("button, [role]")]
      .map(
        (element) => element.getAttribute("aria-label") ?? element.textContent
      )
      .filter((name) => name);
    expect(names).toContain("Sobre Categorias");
    expect(names.at(-1)).toBe("Nova categoria");
    expect(
      screen.getByRole("tablist", { name: "Estado das categorias" })
    ).toBeTruthy();
  });

  it("nas abas sem o botão a linha também fica na largura da lista", async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByText("Nenhuma categoria ativa.");

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await screen.findByText("Nenhuma categoria arquivada.");

    expect(screen.queryByRole("button", { name: "Nova categoria" })).toBeNull();
    expect(statusLine(container).classList.contains(REGISTRY_LIST_WIDTH)).toBe(
      true
    );
  });
});
