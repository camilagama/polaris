// @vitest-environment happy-dom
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
  changeOutcome,
  type NewPasswordProblem,
} from "./password-model";
import {
  CURRENT_PASSWORD_WRONG,
  newPasswordText,
  PASSWORD_REQUIRED,
} from "./password-texts";

const postAuth = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { state: "ready" },
    retry: vi.fn(),
  }),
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

vi.mock("../app-shell/session-ended-notice", () => ({
  SessionEndedNotice: () => <div data-testid="session-ended" />,
}));

vi.mock("../offline/logout-dialog", () => ({
  LogoutDialog: () => <div data-testid="logout-dialog" />,
}));

const { ChangePasswordForm } = await import("./change-password-page");

const CURRENT = "Atual123!";
const NEXT = "Nova12345!";
const TOO_LONG = `Aa1!${"x".repeat(140)}`;

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
const currentField = () => field("current-password");
const nextField = () => field("new-password");
const submitButton = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

async function send() {
  await act(async () => {
    fireEvent.click(submitButton());
    await Promise.resolve();
  });
}

function describedBy(input: HTMLInputElement) {
  return (input.getAttribute("aria-describedby") ?? "").split(" ");
}

function problemText(code: string, problem: NewPasswordProblem) {
  expect(changeOutcome(answer(400, code))).toEqual({
    kind: "password",
    problem,
  });
  return newPasswordText(problem);
}

beforeEach(() => {
  postAuth.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("trocar a senha: o erro sai quando a senha é digitada de novo", () => {
  it("senha atual vazia: o erro aparece com foco e a primeira letra tira texto, aria-invalid e a referência", async () => {
    render(<ChangePasswordForm />);
    type(nextField(), NEXT);
    await send();
    const errorId = describedBy(currentField()).find((id) =>
      id.endsWith("-error")
    );
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(currentField().getAttribute("aria-invalid")).toBe("true");
    expect(errorId).toBeTruthy();

    type(currentField(), "A");

    expect(screen.queryByText(PASSWORD_REQUIRED)).toBeNull();
    expect(currentField().getAttribute("aria-invalid")).toBeNull();
    expect(describedBy(currentField())).not.toContain(errorId);
  });

  it("senha atual errada: o erro aparece com foco e a primeira letra o tira", async () => {
    postAuth.mockResolvedValueOnce(answer(400, "INVALID_PASSWORD"));
    render(<ChangePasswordForm />);
    type(currentField(), CURRENT);
    type(nextField(), NEXT);
    await send();
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(currentField().getAttribute("aria-invalid")).toBe("true");

    type(currentField(), "A");

    expect(screen.queryByText(CURRENT_PASSWORD_WRONG)).toBeNull();
    expect(currentField().getAttribute("aria-invalid")).toBeNull();
    expect(
      describedBy(currentField()).some((id) => id.endsWith("-error"))
    ).toBe(false);
  });

  it("nova senha recusada pelo servidor: a primeira mudança tira a frase e o campo deixa de ser inválido", async () => {
    postAuth.mockResolvedValueOnce(answer(400, "password_too_long"));
    render(<ChangePasswordForm />);
    type(currentField(), CURRENT);
    type(nextField(), NEXT);
    await send();
    const text = problemText("password_too_long", "too_long");
    expect(screen.getByText(text)).toBeTruthy();
    expect(nextField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(nextField());

    type(nextField(), `${NEXT}1`);

    expect(screen.queryByText(text)).toBeNull();
    expect(nextField().getAttribute("aria-invalid")).toBeNull();
    expect(describedBy(nextField()).some((id) => id.endsWith("-error"))).toBe(
      false
    );
  });

  it("com os dois erros na tela, corrigir um mantém o outro", async () => {
    render(<ChangePasswordForm />);
    type(nextField(), TOO_LONG);
    await send();
    const longText = newPasswordText("too_long");
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(screen.getByText(longText)).toBeTruthy();

    type(currentField(), CURRENT);

    expect(screen.queryByText(PASSWORD_REQUIRED)).toBeNull();
    expect(screen.getByText(longText)).toBeTruthy();
    expect(nextField().getAttribute("aria-invalid")).toBe("true");

    type(currentField(), "");
    await send();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();

    type(nextField(), NEXT);

    expect(screen.queryByText(longText)).toBeNull();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(currentField().getAttribute("aria-invalid")).toBe("true");
  });

  it("requisito que falta depois do envio continua em vermelho enquanto faltar", async () => {
    render(<ChangePasswordForm />);
    type(currentField(), CURRENT);
    type(nextField(), "abc");
    await send();
    expect(nextField().getAttribute("aria-invalid")).toBe("true");

    type(currentField(), `${CURRENT}1`);

    expect(nextField().getAttribute("aria-invalid")).toBe("true");
    expect(
      document.querySelectorAll('li[data-met="false"].text-destructive').length
    ).toBeGreaterThan(0);

    type(nextField(), "abcd");

    expect(nextField().getAttribute("aria-invalid")).toBe("true");
    const red = document.querySelectorAll(
      'li[data-met="false"].text-destructive'
    );
    expect(red.length).toBeGreaterThan(0);

    type(nextField(), NEXT);

    expect(nextField().getAttribute("aria-invalid")).toBeNull();
    expect(
      document.querySelectorAll('li[data-met="false"].text-destructive').length
    ).toBe(0);
  });
});
