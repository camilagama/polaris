// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeStored } from "../lib/list-return-storage";
import { SALE_DRAFT_KEY_PREFIX } from "../sales/sale-draft-storage";
import { AppShell } from "./app-shell";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), offlineBuild: false }));

vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return mocks.offlineBuild;
  },
}));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...actual,
    browserConnection: { ...actual.browserConnection, fetch: mocks.fetch },
  };
});
vi.mock("../lib/current-organization", () => {
  const current = { id: "loja-a", name: "Mercearia da Ana", role: "owner" };
  return {
    useOrganizationLoad: () => ({
      billingSelfService: false,
      load: { current, organizations: [current], status: "ready" },
      mediaThumbs: false,
      reload: () => undefined,
      select: () => undefined,
    }),
  };
});
vi.mock("../lib/plan-read", () => ({
  planRead: { get: () => new Promise(() => undefined) },
}));
vi.mock("./signed-in-email", () => ({
  useSignedInEmail: () => "ana@exemplo.com",
}));

const FAILED = "Não foi possível sair. Confira a conexão e tente novamente.";
const MENU_BUTTON = /^Loja, conta e ajuda/;
const LIST_KEY = "polaris.lists.return.v1:entrada";
const DRAFT_KEY = `${SALE_DRAFT_KEY_PREFIX}loja-a`;

const storeMenu = () => screen.getByRole("button", { name: MENU_BUTTON });
const leaveItem = () => screen.getByRole("menuitem", { name: "Sair" });

async function openMenu() {
  const user = userEvent.setup();
  render(
    <AppShell navId="home">
      <p>a tela</p>
    </AppShell>
  );
  await user.click(storeMenu());
  await screen.findByRole("menu");
  return user;
}

function keepInTheTab() {
  writeStored("entrada", {
    filter: "",
    list: "customers",
    organizationId: "loja-a",
    query: "Maria",
    scrollY: 40,
    userId: "usuario-a",
  });
  window.sessionStorage.setItem(DRAFT_KEY, "{}");
}

let assign: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.offlineBuild = false;
  window.sessionStorage.clear();
  window.localStorage.clear();
  // the shell's own reads stay on their way instead of reaching for a server
  vi.stubGlobal("fetch", () => new Promise(() => undefined));
  assign = vi
    .spyOn(window.location, "assign")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Sair no menu da loja, sem uso offline", () => {
  it("encerra a sessão, apaga o que a aba guardava da pessoa e vai ao início", async () => {
    mocks.fetch.mockResolvedValue({ ok: true });
    keepInTheTab();
    const user = await openMenu();
    expect(window.sessionStorage.getItem(LIST_KEY)).not.toBeNull();

    await user.click(leaveItem());

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" })
    );
    expect(window.sessionStorage.getItem(LIST_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("enquanto sai diz Saindo…, e o item desligado não pede de novo", async () => {
    mocks.fetch.mockReturnValue(new Promise(() => undefined));
    const user = await openMenu();

    await user.click(leaveItem());

    expect((await screen.findByText("Saindo…")).getAttribute("role")).toBe(
      "status"
    );
    await user.click(storeMenu());
    expect(leaveItem().getAttribute("aria-disabled")).toBe("true");
    await user.click(leaveItem());
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("sem rede diz que não saiu, fica na tela e Sair continua no menu", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    keepInTheTab();
    const user = await openMenu();

    await user.click(leaveItem());

    expect((await screen.findByRole("alert")).textContent).toContain(FAILED);
    expect(document.activeElement).toBe(storeMenu());
    expect(assign).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(DRAFT_KEY)).not.toBeNull();
    await user.click(storeMenu());
    expect(leaveItem().getAttribute("aria-disabled")).not.toBe("true");
  });
});

describe("Sair no menu da loja, numa versão com uso offline", () => {
  it("sem o runtime à mão não encerra a sessão: a fila nunca é pulada", async () => {
    mocks.offlineBuild = true;
    const user = await openMenu();

    await user.click(leaveItem());
    await user.click(storeMenu());

    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
