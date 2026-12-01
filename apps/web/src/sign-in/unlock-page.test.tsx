// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import type { EntryMethods } from "./entry-methods";
import type { AuthAnswer } from "./password-model";
import {
  FORGOT_PASSWORD_LINK,
  failureText,
  GO_TO_SIGN_IN,
  TRY_AGAIN,
  UNLOCK_CHECKING,
  UNLOCK_DONE,
  UNLOCK_INVALID,
  UNLOCK_NO_LINK,
  UNLOCK_PAGE_TITLE,
} from "./password-texts";
import { UnlockPage } from "./unlock-page";

const mocks = vi.hoisted(() => ({
  methods: { current: null as unknown },
  postAuth: vi.fn(),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: mocks.methods.current,
    retry: vi.fn(),
  }),
}));

const ALERT_ICON = "svg.lucide-circle-alert";
const LINK_URL = "/desbloquear#token=tok-link";

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setMethods(methods: EntryMethods) {
  mocks.methods.current = methods;
}

function pending() {
  return deferred<AuthAnswer>();
}

beforeEach(() => {
  mocks.postAuth.mockReset();
  setMethods({ google: true, siteKey: "k", state: "ready" });
  window.history.replaceState({}, "", LINK_URL);
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

function alertOf(text: string): HTMLElement {
  const node = screen.getByText(text).closest('[role="alert"]');
  if (!(node instanceof HTMLElement)) {
    throw new Error(`o texto "${text}" não está num alerta`);
  }
  return node;
}

async function findAlertOf(text: string): Promise<HTMLElement> {
  await screen.findByText(text);
  return alertOf(text);
}

function linkNamed(name: string): HTMLAnchorElement {
  const link = screen.getByRole("link", { name });
  if (!(link instanceof HTMLAnchorElement)) {
    throw new Error(`"${name}" não é um link`);
  }
  return link;
}

describe("a página do link de desbloqueio", () => {
  it("o token sai da barra no primeiro render e a requisição roda uma vez, no corpo", async () => {
    const wait = pending();
    mocks.postAuth.mockReturnValue(wait.promise);

    const view = render(<UnlockPage />);

    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/desbloquear");
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledWith("/api/login-unlock", {
      token: "tok-link",
    });
    expect(screen.getByText(UNLOCK_CHECKING)).toBeTruthy();
    expect(document.title).toBe(documentTitle(UNLOCK_PAGE_TITLE));

    view.rerender(<UnlockPage />);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);

    await act(async () => {
      wait.resolve(answer(200));
      await wait.promise;
    });
    expect(screen.getByText(UNLOCK_DONE)).toBeTruthy();
  });

  it("o modo estrito do React não pede o desbloqueio duas vezes", async () => {
    mocks.postAuth.mockResolvedValue(answer(200));

    render(
      <StrictMode>
        <UnlockPage />
      </StrictMode>
    );

    await screen.findByText(UNLOCK_DONE);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
  });

  it("o mesmo link outra vez responde desbloqueado, com o caminho para Entrar", async () => {
    mocks.postAuth.mockResolvedValue(answer(200));

    render(<UnlockPage />);
    expect(await screen.findByText(UNLOCK_DONE)).toBeTruthy();
    cleanup();

    window.history.replaceState({}, "", LINK_URL);
    render(<UnlockPage />);

    expect(await screen.findByText(UNLOCK_DONE)).toBeTruthy();
    expect(mocks.postAuth).toHaveBeenCalledTimes(2);
    expect(mocks.postAuth).toHaveBeenLastCalledWith("/api/login-unlock", {
      token: "tok-link",
    });
    expect(linkNamed(GO_TO_SIGN_IN).getAttribute("href")).toBe("/entrar");
    expect(screen.queryByText(UNLOCK_CHECKING)).toBeNull();
  });

  it.each(["unlock_link_invalid", "verification_link_expired"])(
    "o link inválido (%s) é um alerta, com Entrar e Esqueci a senha, e não diz desbloqueado",
    async (code) => {
      mocks.postAuth.mockResolvedValue(answer(400, code));

      render(<UnlockPage />);

      const alert = await findAlertOf(UNLOCK_INVALID);
      expect(alert.querySelector(ALERT_ICON)).not.toBeNull();
      expect(screen.queryByText(UNLOCK_DONE)).toBeNull();
      expect(screen.queryByRole("button", { name: TRY_AGAIN })).toBeNull();
      expect(linkNamed(GO_TO_SIGN_IN).getAttribute("href")).toBe("/entrar");
      expect(linkNamed(FORGOT_PASSWORD_LINK).getAttribute("href")).toBe(
        "/esqueci-a-senha"
      );
    }
  );

  it("a falha de limite e a de conexão dizem coisas diferentes", () => {
    expect(failureText("limit", "other")).not.toBe(
      failureText("unavailable", "other")
    );
  });

  it.each([
    [
      "limit",
      () => Promise.resolve(answer(429)),
      failureText("limit", "other"),
    ],
    [
      "unavailable",
      () => Promise.resolve(answer(0)),
      failureText("unavailable", "other"),
    ],
    [
      "unavailable com a requisição rejeitada",
      () => Promise.reject(new Error("rede")),
      failureText("unavailable", "other"),
    ],
  ])(
    "a falha %s mostra o alerta e Tentar novamente pede de novo pela segunda vez",
    async (_name, first, text) => {
      const retry = pending();
      mocks.postAuth
        .mockImplementationOnce(first)
        .mockReturnValueOnce(retry.promise);

      render(<UnlockPage />);

      const alert = await findAlertOf(text);
      expect(alert.querySelector(ALERT_ICON)).not.toBeNull();
      expect(mocks.postAuth).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));

      expect(mocks.postAuth).toHaveBeenCalledTimes(2);
      expect(mocks.postAuth).toHaveBeenLastCalledWith("/api/login-unlock", {
        token: "tok-link",
      });
      expect(screen.getByText(UNLOCK_CHECKING)).toBeTruthy();
      expect(screen.queryByText(text)).toBeNull();

      await act(async () => {
        retry.resolve(answer(200));
        await retry.promise;
      });
      expect(screen.getByText(UNLOCK_DONE)).toBeTruthy();
    }
  );

  it("sem o link é uma instrução, não uma falha: aviso neutro com os dois caminhos e sem requisição", () => {
    window.history.replaceState({}, "", "/desbloquear");

    render(<UnlockPage />);

    const notice = screen.getByText(UNLOCK_NO_LINK).closest('[role="status"]');
    expect(notice).not.toBeNull();
    expect(notice?.querySelector(ALERT_ICON)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(linkNamed(GO_TO_SIGN_IN).getAttribute("href")).toBe("/entrar");
    expect(linkNamed(FORGOT_PASSWORD_LINK).getAttribute("href")).toBe(
      "/esqueci-a-senha"
    );
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("com a senha desligada a página não desenha nada e não pede o desbloqueio", () => {
    setMethods({ state: "off" });

    const view = render(<UnlockPage />);

    expect(view.container.innerHTML).toBe("");
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });
});
