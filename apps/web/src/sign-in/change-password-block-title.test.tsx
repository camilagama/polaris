// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_LABEL } from "../app-shell/navigation-model";
import { TabPanelScope } from "../app-shell/screen-title";
import {
  CHANGE_SUPPORT,
  changeCancelLabel,
  SHOW_PASSWORD_LABEL,
} from "./password-texts";
import type { AuthMethodsView } from "./sign-in-model";

const mocks = vi.hoisted(() => ({ loadAuthMethods: vi.fn() }));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  loadAuthMethods: mocks.loadAuthMethods,
}));

vi.mock("./turnstile", () => ({
  challengeToken: vi.fn(),
  useChallenge: () => ({
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  }),
}));

vi.mock("../app-shell/not-found-page", () => ({ NotFoundPage: () => null }));
vi.mock("../app-shell/session-ended-notice", () => ({
  SessionEndedNotice: () => null,
}));
vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => ({
    blocked: null,
    busy: false,
    cancel: vi.fn(),
    discard: vi.fn(),
    message: null,
    showAttention: vi.fn(),
    start: vi.fn(),
  }),
}));
vi.mock("../offline/logout-dialog", () => ({ LogoutDialog: () => null }));

const { ChangePasswordPage } = await import("./change-password-page");

const READY: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const TITLE = "Trocar senha";
const TRY_AGAIN_NAME = "Tentar novamente";

async function settle() {
  await act(async () => {
    await new Promise<void>((done) => {
      setTimeout(done, 0);
    });
  });
}

async function open(inTab: boolean) {
  const page = <ChangePasswordPage />;
  render(inTab ? <TabPanelScope>{page}</TabPanelScope> : page);
  await settle();
}

function visibleOrder(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("input, button, a"))
    .map(
      (node) =>
        node.getAttribute("name") ??
        node.getAttribute("aria-label") ??
        node.textContent?.trim() ??
        ""
    )
    .filter(Boolean);
}

beforeEach(() => {
  mocks.loadAuthMethods.mockReset();
  mocks.loadAuthMethods.mockResolvedValue(READY);
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe.each([
  { inTab: false, level: 1, where: "na página sozinha" },
  { inTab: true, level: 2, where: "na aba Senha" },
])("o bloco do formulário $where", ({ inTab, level }) => {
  it("não repete o título: nenhum cabeçalho Senha, só o Trocar senha da tela", async () => {
    await open(inTab);
    const headings = screen.getAllByRole("heading");
    expect(headings.map((heading) => heading.textContent)).toEqual([TITLE]);
    expect(screen.getByRole("heading", { level }).textContent).toBe(TITLE);
    expect(screen.queryByRole("heading", { name: "Senha" })).toBeNull();
  });

  it("é a região nomeada Trocar senha, apontando para o título da tela", async () => {
    await open(inTab);
    const region = screen.getByRole("region", { name: TITLE });
    const heading = screen.getByRole("heading", { level });
    expect(region.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(region.querySelector("form")).toBeTruthy();
    expect(within(region).queryByRole("heading")).toBeNull();
  });

  it("os campos, os botões e a frase de apoio ficam como estavam, na mesma ordem", async () => {
    await open(inTab);
    expect(screen.getByText(CHANGE_SUPPORT)).toBeTruthy();
    const region = screen.getByRole("region", { name: TITLE });
    expect(visibleOrder(region)).toEqual([
      "current-password",
      SHOW_PASSWORD_LABEL,
      "new-password",
      SHOW_PASSWORD_LABEL,
      "Trocar senha",
      changeCancelLabel(ACCOUNT_LABEL),
    ]);
  });
});

describe("o foco no título da tela", () => {
  it("a página sozinha leva o foco ao título e o devolve a ele quando a leitura volta", async () => {
    mocks.loadAuthMethods.mockResolvedValueOnce(null);
    await open(false);
    const retry = screen.getByRole("button", { name: TRY_AGAIN_NAME });
    act(() => {
      retry.focus();
    });
    fireEvent.click(retry);
    await settle();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
    expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
  });
});
