// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { carryForgotEmail } from "../sign-in/forgot-email-memory";
import { App } from "./app";

vi.mock("../sign-in/sign-in-page", () => ({ SignInPage: () => null }));
vi.mock("../sign-in/sign-up-page", () => ({ SignUpPage: () => null }));
vi.mock("../sign-in/forgot-password-page", () => ({
  ForgotPasswordPage: () => null,
}));
vi.mock("../legal/legal-app", () => ({ LegalApp: () => null }));
vi.mock("../lib/current-organization", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/current-organization")>()),
  OrganizationProvider: () => null,
}));

const EMAIL = "quem@exemplo.com";

const stored = () => JSON.stringify({ ...sessionStorage });

beforeEach(() => {
  carryForgotEmail(EMAIL);
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("App: o e-mail levado de Entrar dura uma carga de página", () => {
  // "/" is where whoever just signed in lands
  it.each(["/", "/entrar", "/criar-conta", "/termos"])(
    "a carga de %s apaga o que o destino não leu",
    (path) => {
      window.history.replaceState({}, "", path);

      render(<App />);

      expect(stored()).not.toContain(EMAIL);
    }
  );

  it("a carga de /esqueci-a-senha o deixa para a tela ler", () => {
    window.history.replaceState({}, "", "/esqueci-a-senha");

    render(<App />);

    expect(stored()).toContain(EMAIL);
  });
});
