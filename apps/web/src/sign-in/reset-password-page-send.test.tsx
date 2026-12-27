// @vitest-environment happy-dom

import { PASSWORD_MAX_CHARACTERS } from "@polaris/domain/auth/password-rules";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AuthAnswer,
  type NewPasswordProblem,
  newPasswordProblem,
} from "./password-model";
import {
  CHALLENGE_BLOCKED_LINK,
  failureText,
  NEW_PASSWORD_LABEL,
  newPasswordText,
  PASSWORD_REQUIREMENTS_LABEL,
  RESET_BUTTON,
  RESET_DONE,
  TOO_MANY_TRIES,
  TRY_AGAIN,
} from "./password-texts";
import { ResetPasswordForm } from "./reset-password-page";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
  useChallenge: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: mocks.useChallenge,
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const STRONG = "Segredo123!";

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

function challengeIn(state: "blocked" | "idle" | "loading") {
  const challenge = {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state,
  };
  mocks.useChallenge.mockReturnValue(challenge);
}

const field = () => screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL);
const button = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: RESET_BUTTON });
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });

async function submit() {
  const form = field().closest("form");
  if (!form) {
    throw new Error("sem formulário");
  }
  await act(async () => {
    fireEvent.submit(form);
    await Promise.resolve();
  });
}

const described = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id));

const renderForm = () =>
  render(<ResetPasswordForm siteKey="k" token="tok-link" />);

beforeEach(() => {
  mocks.challengeToken.mockReset().mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockReset().mockResolvedValue(answer(200));
  mocks.useChallenge.mockReset();
  challengeIn("idle");
});

afterEach(() => {
  cleanup();
});

describe("o envio da senha nova", () => {
  it("o desafio é pedido com a ação da troca, que o servidor confere", () => {
    renderForm();

    expect(mocks.useChallenge).toHaveBeenCalledWith("k", "password_reset");
  });

  it("um envio novo tira o aviso do anterior enquanto a resposta não chega", async () => {
    mocks.postAuth.mockResolvedValueOnce(answer(429, "auth_rate_limited"));
    renderForm();
    type(STRONG);
    await submit();
    expect(screen.getByText(TOO_MANY_TRIES)).toBeTruthy();

    let resolve: (value: AuthAnswer) => void = () => undefined;
    mocks.postAuth.mockReturnValueOnce(
      new Promise<AuthAnswer>((done) => {
        resolve = done;
      })
    );
    await submit();

    expect(screen.queryByText(TOO_MANY_TRIES)).toBeNull();
    await act(async () => {
      resolve(answer(200));
      await Promise.resolve();
    });
    expect(screen.getByText(RESET_DONE)).toBeTruthy();
  });

  it("depois de a confirmação falhar o botão volta a aceitar o envio", async () => {
    mocks.challengeToken.mockResolvedValueOnce({ failure: "challenge" });
    renderForm();
    type(STRONG);
    await submit();

    expect(screen.getByText(failureText("challenge", "reset"))).toBeTruthy();
    expect(button().disabled).toBe(false);
    expect(button().getAttribute("aria-busy")).toBeNull();

    await submit();
    expect(screen.getByText(RESET_DONE)).toBeTruthy();
  });
});

describe("a regra que falta na senha nova", () => {
  it("com uma só regra faltando o botão fica marcado como desligado e nomeia a lista", () => {
    renderForm();
    type("Segredosegredo");

    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(described(button())).toEqual([
      screen.getByRole("list", { name: PASSWORD_REQUIREMENTS_LABEL }),
    ]);
  });

  it("marca o campo sem repetir a regra numa linha de erro", async () => {
    renderForm();
    type("abc");
    await submit();

    const problem = newPasswordProblem("abc") as NewPasswordProblem;
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(newPasswordText(problem))).toBeNull();
  });

  it("depois de uma senha longa demais, digitar de novo não marca o campo antes do próximo envio", async () => {
    renderForm();
    type(`${STRONG}${"a".repeat(PASSWORD_MAX_CHARACTERS)}`);
    await submit();
    expect(screen.getByText(newPasswordText("too_long"))).toBeTruthy();

    type("abc");

    expect(field().getAttribute("aria-invalid")).toBeNull();
  });
});

describe("a confirmação na página da senha nova", () => {
  it("enquanto carrega, o botão não aceita o toque", () => {
    challengeIn("loading");
    renderForm();
    type(STRONG);

    expect(button().disabled).toBe(true);
  });

  it("bloqueada, manda abrir o link de novo, sem 'Tentar novamente', e o botão diz o motivo", () => {
    challengeIn("blocked");
    renderForm();
    type(STRONG);

    expect(screen.getByRole("alert").textContent).toBe(CHALLENGE_BLOCKED_LINK);
    expect(screen.queryByRole("button", { name: TRY_AGAIN })).toBeNull();
    expect(described(button()).map((node) => node?.textContent)).toEqual([
      CHALLENGE_BLOCKED_LINK,
    ]);
  });
});
