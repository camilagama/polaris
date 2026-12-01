// @vitest-environment happy-dom

import { PASSWORD_MAX_CHARACTERS } from "@polaris/domain/auth/password-rules";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import type { AuthAnswer } from "./password-model";
import {
  ASK_NEW_LINK,
  BACK_TO_SIGN_IN,
  failureText,
  GO_TO_SIGN_IN,
  HIDE_PASSWORD_LABEL,
  NEW_PASSWORD_LABEL,
  newPasswordText,
  RESET_BUTTON,
  RESET_DONE,
  RESET_LINK_INVALID,
  RESET_NO_LINK,
  RESET_PAGE_TITLE,
  RESET_TITLE,
  SHOW_PASSWORD_LABEL,
} from "./password-texts";
import { ResetPasswordForm, ResetPasswordPage } from "./reset-password-page";

const { challengeToken, postAuth } = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken,
  useChallenge: () => ({
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  }),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  }),
}));

const PASSWORD = "Segredo123!";
const LINK_TOKEN = "tok-link";

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const leaveField = () => {
  act(() => field().blur());
  expect(document.activeElement).not.toBe(field());
};
const field = () => screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL);
const form = () => {
  const found = field().closest("form");
  if (!found) {
    throw new Error("sem formulário");
  }
  return found;
};

async function typePassword(value: string) {
  const user = userEvent.setup();
  await user.type(field(), value);
  return user;
}

function renderForm() {
  return render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
}

beforeEach(() => {
  challengeToken.mockReset();
  challengeToken.mockResolvedValue({ token: "tok" });
  postAuth.mockReset();
  window.history.replaceState({}, "", "/redefinir-senha");
});

afterEach(() => {
  cleanup();
  document.title = "";
  window.history.replaceState({}, "", "/");
});

describe("a página do link de redefinição de senha", () => {
  it("o token sai da barra de endereço no primeiro render", () => {
    window.history.replaceState({}, "", `/redefinir-senha#token=${LINK_TOKEN}`);
    render(<ResetPasswordPage />);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/redefinir-senha");
    expect(screen.getByRole("heading", { name: RESET_TITLE })).toBeDefined();
    expect(field()).toBeDefined();
    expect(document.title).toBe(documentTitle(RESET_PAGE_TITLE));
  });

  it("o token tirado do endereço é o que vai ao servidor no envio", async () => {
    postAuth.mockResolvedValue(answer(200));
    window.history.replaceState({}, "", `/redefinir-senha#token=${LINK_TOKEN}`);
    render(<ResetPasswordPage />);
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    expect(await screen.findByText(RESET_DONE)).toBeDefined();
    expect(postAuth).toHaveBeenCalledWith(
      "/api/auth/reset-password",
      { newPassword: PASSWORD, token: LINK_TOKEN },
      { turnstileToken: "tok" }
    );
  });

  it("a recarga pede o link de novo, não diz que venceu", () => {
    render(<ResetPasswordPage />);
    const notice = screen
      .getByText(RESET_NO_LINK)
      .closest('[data-slot="alert"]');
    expect(notice?.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(RESET_LINK_INVALID)).toBeNull();
    expect(
      screen.getByRole("link", { name: ASK_NEW_LINK }).getAttribute("href")
    ).toBe("/esqueci-a-senha");
    expect(
      screen.getByRole("link", { name: BACK_TO_SIGN_IN }).getAttribute("href")
    ).toBe("/entrar");
    expect(screen.queryByLabelText(NEW_PASSWORD_LABEL)).toBeNull();
    expect(postAuth).not.toHaveBeenCalled();
  });
});

describe("o formulário da senha nova", () => {
  it("a senha que falta requisito marca o campo e foca, sem chamar o servidor", async () => {
    renderForm();
    await typePassword("abc");
    leaveField();
    fireEvent.submit(form());
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(challengeToken).not.toHaveBeenCalled();
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("a senha acima do limite mostra o texto do problema, sem chamar o servidor", async () => {
    renderForm();
    const user = userEvent.setup();
    await user.click(field());
    await user.paste(`${PASSWORD}${"a".repeat(PASSWORD_MAX_CHARACTERS + 1)}`);
    leaveField();
    fireEvent.submit(form());
    expect(screen.getByText(newPasswordText("too_long"))).toBeDefined();
    expect(document.activeElement).toBe(field());
    expect(challengeToken).not.toHaveBeenCalled();
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("a senha trocada manda o token do link e o do desafio e mostra Entrar, sem o formulário", async () => {
    postAuth.mockResolvedValue(answer(200));
    renderForm();
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    expect(await screen.findByText(RESET_DONE)).toBeDefined();
    expect(challengeToken).toHaveBeenCalledOnce();
    expect(postAuth).toHaveBeenCalledOnce();
    expect(postAuth).toHaveBeenCalledWith(
      "/api/auth/reset-password",
      { newPassword: PASSWORD, token: LINK_TOKEN },
      { turnstileToken: "tok" }
    );
    expect(
      screen.getByRole("link", { name: GO_TO_SIGN_IN }).getAttribute("href")
    ).toBe("/entrar");
    expect(screen.queryByLabelText(NEW_PASSWORD_LABEL)).toBeNull();
    expect(screen.queryByRole("button", { name: RESET_BUTTON })).toBeNull();
  });

  it("o link inválido troca o formulário por um alerta e pede outro link", async () => {
    postAuth.mockResolvedValue(answer(400, "INVALID_TOKEN"));
    renderForm();
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    const alert = (await screen.findByText(RESET_LINK_INVALID)).closest(
      '[data-slot="alert"]'
    );
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(
      screen.getByRole("link", { name: ASK_NEW_LINK }).getAttribute("href")
    ).toBe("/esqueci-a-senha");
    expect(screen.queryByLabelText(NEW_PASSWORD_LABEL)).toBeNull();
  });

  it("o servidor que recusa a senha mostra o problema e foca o campo, mantendo o formulário", async () => {
    postAuth.mockResolvedValue(answer(400, "password_too_short"));
    renderForm();
    await typePassword(PASSWORD);
    leaveField();
    fireEvent.submit(form());
    expect(await screen.findByText(newPasswordText("too_short"))).toBeDefined();
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe(PASSWORD);
  });

  it("a falha do servidor mostra o texto da falha e mantém o formulário", async () => {
    postAuth.mockResolvedValue(answer(500));
    renderForm();
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    expect(
      await screen.findByText(failureText("unavailable", "reset"))
    ).toBeDefined();
    expect(field().value).toBe(PASSWORD);
  });

  it("o desafio bloqueado mostra o texto do link e não chama o servidor", async () => {
    challengeToken.mockResolvedValue({ failure: "blocked" });
    renderForm();
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    expect(
      await screen.findByText(failureText("blocked", "reset"))
    ).toBeDefined();
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("um envio duplo não chama o desafio nem o servidor de novo", async () => {
    const pending = deferred<AuthAnswer>();
    postAuth.mockReturnValue(pending.promise);
    renderForm();
    await typePassword(PASSWORD);
    fireEvent.submit(form());
    await waitFor(() => expect(postAuth).toHaveBeenCalledOnce());
    fireEvent.submit(form());
    fireEvent.submit(form());
    expect(challengeToken).toHaveBeenCalledOnce();
    expect(postAuth).toHaveBeenCalledOnce();
    act(() => {
      pending.resolve(answer(200));
    });
    expect(await screen.findByText(RESET_DONE)).toBeDefined();
  });

  it("cada envio esconde a senha de novo", async () => {
    postAuth.mockResolvedValue(answer(500));
    renderForm();
    const user = await typePassword(PASSWORD);
    await user.click(screen.getByRole("button", { name: SHOW_PASSWORD_LABEL }));
    expect(field().type).toBe("text");
    expect(
      screen.getByRole("button", { name: HIDE_PASSWORD_LABEL })
    ).toBeDefined();
    fireEvent.submit(form());
    await waitFor(() => expect(field().type).toBe("password"));
    await screen.findByText(failureText("unavailable", "reset"));
  });
});
