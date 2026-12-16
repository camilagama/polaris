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
import { EMAIL_LABEL, PASSWORD_LABEL } from "./password-texts";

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

const PASSWORD = "segredo123";

const answer = (
  status: number,
  code: string | null = null,
  body: Record<string, unknown> | null = null
) => ({ body, code, status });

// the browser drops the focus of a control that turns `disabled` while the request is in flight; happy-dom keeps it
const releaseFocus = () => {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
};

const withReleasedFocus =
  <T,>(value: T) =>
  () => {
    releaseFocus();
    return Promise.resolve(value);
  };

const emailField = () => screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
const passwordField = () =>
  screen.getByLabelText(PASSWORD_LABEL) as HTMLInputElement;
const form = () => screen.getByRole("form", { name: "Entrar" });

const submit = () =>
  act(() => {
    fireEvent.submit(form());
    return Promise.resolve();
  });

function mountAndFill() {
  render(
    <EmailSignInForm
      disabled={false}
      onSignedIn={vi.fn()}
      onUnverified={vi.fn()}
      siteKey={null}
    />
  );
  fireEvent.change(emailField(), { target: { value: "ana@loja.com" } });
  fireEvent.change(passwordField(), { target: { value: PASSWORD } });
  passwordField().focus();
}

beforeEach(() => {
  mocks.challengeToken.mockImplementation(withReleasedFocus({ token: "tok" }));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("a falha comum leva o foco ao aviso", () => {
  const failures = [
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(500))),
      name: "resposta 500",
    },
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(0))),
      name: "sem conexão",
    },
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(429))),
      name: "limite de tentativas",
    },
    {
      arrange: () =>
        mocks.challengeToken.mockImplementation(
          withReleasedFocus({ failure: "challenge" })
        ),
      name: "desafio recusado",
    },
  ];

  it.each(failures)(
    "$name: o foco termina no aviso, também na segunda falha seguida",
    async ({ arrange }) => {
      arrange();
      mountAndFill();

      await submit();
      expect(document.activeElement).toBe(screen.getByRole("alert"));

      await submit();
      expect(document.activeElement).toBe(screen.getByRole("alert"));
    }
  );
});

describe("a senha incorreta mantém o foco no campo da senha", () => {
  it("o aviso não tira o foco da senha, que fica vazia, nas duas tentativas", async () => {
    mocks.postAuth.mockImplementation(withReleasedFocus(answer(401)));
    mountAndFill();

    await submit();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(passwordField());
    expect(passwordField().value).toBe("");

    fireEvent.change(passwordField(), { target: { value: PASSWORD } });
    await submit();
    expect(document.activeElement).toBe(passwordField());
    expect(passwordField().value).toBe("");
  });
});

describe("a falha comum depois da senha incorreta leva o foco ao aviso", () => {
  it.each([
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(500))),
      name: "resposta 500",
    },
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(0))),
      name: "sem conexão",
    },
    {
      arrange: () =>
        mocks.postAuth.mockImplementation(withReleasedFocus(answer(429))),
      name: "limite de tentativas",
    },
    {
      arrange: () =>
        mocks.challengeToken.mockImplementation(
          withReleasedFocus({ failure: "challenge" })
        ),
      name: "desafio recusado",
    },
  ])("$name: o foco sai da senha e termina no aviso", async ({ arrange }) => {
    mocks.postAuth.mockImplementation(withReleasedFocus(answer(401)));
    mountAndFill();

    await submit();
    expect(document.activeElement).toBe(passwordField());

    arrange();
    fireEvent.change(passwordField(), { target: { value: PASSWORD } });
    passwordField().focus();
    await submit();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
    expect(screen.getByRole("alert").textContent).not.toBe("");
  });
});

describe("a pausa e o e-mail não confirmado seguem como estavam", () => {
  it("a pausa do e-mail mostra o aviso e o foco vai a ele", async () => {
    mocks.postAuth.mockImplementation(
      withReleasedFocus(
        answer(429, "auth_login_locked", { retryAfterSeconds: 120 })
      )
    );
    mountAndFill();

    await submit();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("e-mail não confirmado não mostra aviso nem leva o foco a um", async () => {
    mocks.postAuth.mockImplementation(
      withReleasedFocus(answer(403, "EMAIL_NOT_VERIFIED"))
    );
    mountAndFill();

    await submit();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});
