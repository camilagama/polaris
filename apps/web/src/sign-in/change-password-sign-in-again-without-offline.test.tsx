// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";
import { signInPath } from "../lib/sign-in-path";
import { tabHref } from "../app-shell/navigation-model";
import { ChangePasswordForm } from "./change-password-page";
import type { EntryMethods } from "./entry-methods";
import { CHANGE_BUTTON, CHANGE_RECENT_BUTTON } from "./password-texts";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  offlineBuild: false,
  postAuth: vi.fn(),
}));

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
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));
vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { state: "loading" } satisfies EntryMethods,
    retry: vi.fn(),
  }),
}));

const FAILED = "Não foi possível sair. Confira a conexão e tente novamente.";
const UNREADABLE =
  "Não foi possível verificar o trabalho guardado neste aparelho agora. Tente novamente com conexão, depois que o app terminar de abrir.";

const again = () => screen.getByRole("button", { name: CHANGE_RECENT_BUTTON });

async function mountRecentLoginRequired() {
  mocks.postAuth.mockResolvedValueOnce({
    body: null,
    code: "fresh_session_required",
    status: 403,
  });
  render(<ChangePasswordForm />);
  for (const [name, value] of [
    ["current-password", "Atual123!"],
    ["new-password", "Nova12345!"],
  ]) {
    fireEvent.change(
      document.querySelector(`input[name="${name}"]`) as HTMLInputElement,
      { target: { value } }
    );
  }
  await settleLateRead(() =>
    screen.getByRole("button", { name: CHANGE_BUTTON }).click()
  );
}

async function signInAgain() {
  act(() => {
    again().focus();
  });
  await settleLateRead(() => again().click());
}

let assign: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.postAuth.mockReset();
  mocks.offlineBuild = false;
  assign = vi
    .spyOn(window.location, "assign")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Entrar de novo em Trocar senha, sem uso offline", () => {
  it("sai e leva à entrada, com a volta para a troca de senha", async () => {
    mocks.fetch.mockResolvedValue({ ok: true });
    await mountRecentLoginRequired();

    await signInAgain();

    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" })
    );
    expect(assign).toHaveBeenCalledWith(
      signInPath({
        reason: "recente",
        returnTo: tabHref("account", "senha"),
      })
    );
    expect(screen.queryByText(UNREADABLE)).toBeNull();
  });

  it("uma falha de rede diz o que houve e mantém o botão", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await mountRecentLoginRequired();

    await signInAgain();

    expect(screen.getByText(FAILED)).toBeTruthy();
    expect(again().hasAttribute("disabled")).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("Entrar de novo numa versão com uso offline", () => {
  it("sem o runtime à mão não encerra a sessão: a fila nunca é pulada", async () => {
    mocks.offlineBuild = true;
    await mountRecentLoginRequired();

    await signInAgain();

    expect(screen.getByText(UNREADABLE)).toBeTruthy();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
