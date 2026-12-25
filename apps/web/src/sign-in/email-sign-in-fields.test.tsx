// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmailSignInForm } from "./email-sign-in-form";
import {
  EMAIL_LABEL,
  emailText,
  INCORRECT_CREDENTIALS,
  PASSWORD_LABEL,
  SIGN_IN_BUTTON,
} from "./password-texts";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => {
  const challenge = {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  };
  return {
    challengeToken: mocks.challengeToken,
    useChallenge: () => challenge,
  };
});

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const form = (disabled: boolean) => (
  <EmailSignInForm
    disabled={disabled}
    onSignedIn={vi.fn()}
    onUnverified={vi.fn()}
    siteKey={null}
  />
);

const emailField = () => screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
const passwordField = () =>
  screen.getByLabelText(PASSWORD_LABEL) as HTMLInputElement;
const submitButton = () =>
  screen.getByRole("button", { name: SIGN_IN_BUTTON }) as HTMLButtonElement;

const type = (input: HTMLInputElement, value: string) =>
  fireEvent.change(input, { target: { value } });

const submit = () =>
  act(async () => {
    fireEvent.submit(screen.getByRole("form", { name: SIGN_IN_BUTTON }));
    await Promise.resolve();
  });

beforeEach(() => {
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Entrar: os campos e o botão", () => {
  it("a senha preenchida pelo gerenciador abre a parte da senha, mesmo sem o e-mail", () => {
    const { container } = render(form(false));
    const region = () => container.querySelector('[data-slot="progressive"]');
    expect(region()?.hasAttribute("data-open")).toBe(false);

    type(passwordField(), "segredo123");

    expect(region()?.hasAttribute("data-open")).toBe(true);
  });

  it("Enter com o e-mail vazio pede o e-mail, sem chamá-lo de inválido", () => {
    render(form(false));

    fireEvent.keyDown(emailField(), { key: "Enter" });

    expect(screen.getByText(emailText("required") as string)).toBeTruthy();
    expect(screen.queryByText(emailText("invalid") as string)).toBeNull();
  });

  it("depois de senha incorreta, o campo do e-mail também aponta para o aviso", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 401 });
    render(form(false));
    type(emailField(), "ana@loja.com");
    type(passwordField(), "segredo123");

    await submit();

    const alert = screen
      .getByText(INCORRECT_CREDENTIALS, { exact: false })
      .closest('[role="alert"]') as HTMLElement;
    expect(alert.id).not.toBe("");
    expect(emailField().getAttribute("aria-describedby")?.split(" ")).toContain(
      alert.id
    );
  });

  it("sem conexão o campo do e-mail fica desligado", () => {
    const view = render(form(false));
    expect(emailField().disabled).toBe(false);

    view.rerender(form(true));

    expect(emailField().disabled).toBe(true);
  });

  it("a conexão cai com tudo preenchido: Entrar fica desligado", () => {
    const view = render(form(false));
    type(emailField(), "ana@loja.com");
    type(passwordField(), "segredo123");
    expect(submitButton().disabled).toBe(false);

    view.rerender(form(true));

    expect(submitButton().disabled).toBe(true);
  });
});
