// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportClientError } from "../lib/client-errors";
import { App } from "./app";

vi.mock("../lib/client-errors", () => ({ reportClientError: vi.fn() }));
vi.mock("../observability/sentry", () => ({
  reportRenderError: vi.fn(),
  sentryActive: vi.fn(() => false),
}));

function failToDraw(): never {
  throw new Error("falha ao desenhar");
}

vi.mock("../sign-in/sign-in-page", () => ({ SignInPage: () => failToDraw() }));
vi.mock("../legal/acceptance/acceptance-page", () => ({
  AcceptancePage: () => failToDraw(),
}));
vi.mock("../organization/closed-store-page", () => ({
  ClosedStorePage: () => failToDraw(),
}));
vi.mock("../legal/legal-app", () => ({ LegalApp: () => failToDraw() }));
vi.mock("../lib/current-organization", () => ({
  OrganizationProvider: () => failToDraw(),
}));

const FAILED_TO_OPEN =
  "O Polaris não conseguiu abrir. Recarregue a página para tentar novamente.";
const GENERIC_MESSAGE = "Se não abrir de novo, recarregue a página.";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(reportClientError).mockClear();
  window.history.replaceState({}, "", "/");
});

async function expectFailedToOpenPanel(address: string) {
  window.history.replaceState({}, "", address);
  render(<App />);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Esta tela não abriu");
  expect(alert.textContent).toContain(FAILED_TO_OPEN);
  expect(alert.textContent).not.toContain(GENERIC_MESSAGE);
  expect(reportClientError).toHaveBeenCalledTimes(1);
}

describe("App: o painel de quando a página inteira não abre", () => {
  it("na entrada (SignInApp)", async () => {
    await expectFailedToOpenPanel("/entrar");
  });

  it("no aceite (AcceptanceApp)", async () => {
    await expectFailedToOpenPanel("/aceite");
  });

  it("na loja encerrada (ClosedStoreApp)", async () => {
    await expectFailedToOpenPanel("/loja-encerrada");
  });

  it("numa página legal", async () => {
    await expectFailedToOpenPanel("/privacidade");
  });

  it("no app da loja, quando o erro vem de um provedor (StoreApp)", async () => {
    await expectFailedToOpenPanel("/");
  });
});
