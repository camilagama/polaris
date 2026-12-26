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
import { forgetForgotEmail } from "./forgot-email-memory";
import { ForgotPasswordPage } from "./forgot-password-page";
import {
  EMAIL_LABEL,
  FORGOT_BUTTON,
  FORGOT_PASSWORD_LINK,
  FORGOT_SENT_TITLE,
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

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  }),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const EMAIL = "maria.aparecida.dos.santos@importadora-exemplo.com.br";

const emailField = () => screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
const forgotLink = () =>
  screen.getByRole("link", { name: FORGOT_PASSWORD_LINK });

function mountSignIn() {
  return render(
    <EmailSignInForm
      disabled={false}
      onSignedIn={vi.fn()}
      onUnverified={vi.fn()}
      siteKey={null}
    />
  );
}

/** Types the e-mail on "Entrar" and taps the link; the page load it starts is what the unmount stands for. */
function tapForgot(email = EMAIL, init?: MouseEventInit) {
  const view = mountSignIn();
  fireEvent.change(emailField(), { target: { value: email } });
  fireEvent.click(forgotLink(), init);
  view.unmount();
}

const stored = () =>
  JSON.stringify([{ ...sessionStorage }, { ...localStorage }]);

// the DOM of the tests would follow the link: the address stays where it is
const stay = (event: Event) => {
  if ((event.target as Element).closest("a")) {
    event.preventDefault();
  }
};

beforeEach(() => {
  document.addEventListener("click", stay);
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
  document.removeEventListener("click", stay);
  vi.restoreAllMocks();
  vi.resetAllMocks();
  forgetForgotEmail();
  sessionStorage.clear();
  localStorage.clear();
});

describe("o e-mail de Entrar chega em Esqueci a senha", () => {
  it("o toque no link abre a outra tela com o mesmo valor no campo", () => {
    tapForgot();

    render(<ForgotPasswordPage />);

    expect(emailField().value).toBe(EMAIL);
    expect(mocks.postAuth).not.toHaveBeenCalled();
    expect(mocks.challengeToken).not.toHaveBeenCalled();
  });

  it("digitar não grava nada: só o toque no link", () => {
    mountSignIn();
    fireEvent.change(emailField(), { target: { value: EMAIL } });
    expect(stored()).not.toContain("maria");

    fireEvent.click(forgotLink());

    expect(JSON.stringify({ ...sessionStorage })).toContain(EMAIL);
    expect(JSON.stringify({ ...localStorage })).not.toContain("maria");
    expect(forgotLink().getAttribute("href")).toBe("/esqueci-a-senha");
    expect(window.location.href).not.toContain("maria");
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Command", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
  ])("com %s o link abre em outro lugar: nada fica nesta aba", (_, init) => {
    tapForgot(EMAIL, init);

    expect(stored()).not.toContain("maria");
  });

  it("é lido uma vez: apagado da aba, e a tela aberta de novo (voltar e avançar) vem vazia", () => {
    tapForgot();

    const first = render(<ForgotPasswordPage />);
    expect(emailField().value).toBe(EMAIL);
    expect(stored()).not.toContain("maria");
    first.unmount();

    render(<ForgotPasswordPage />);
    expect(emailField().value).toBe("");
  });

  it("aberta direto, o campo vem vazio", () => {
    render(<ForgotPasswordPage />);

    expect(emailField().value).toBe("");
  });

  it("com o armazenamento recusado o link funciona, o campo vem vazio e o envio funciona", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("recusado", "SecurityError");
    });
    tapForgot();
    // the next page load starts with no memory of the former page
    forgetForgotEmail();

    render(<ForgotPasswordPage />);
    expect(emailField().value).toBe("");

    fireEvent.change(emailField(), { target: { value: EMAIL } });
    await act(() => {
      fireEvent.click(screen.getByRole("button", { name: FORGOT_BUTTON }));
      return Promise.resolve();
    });

    expect(
      await screen.findByRole("heading", { name: FORGOT_SENT_TITLE })
    ).toBeTruthy();
    expect(mocks.postAuth).toHaveBeenCalledWith(
      "/api/auth/request-password-reset",
      { email: EMAIL },
      { turnstileToken: "tok" }
    );
  });
});
