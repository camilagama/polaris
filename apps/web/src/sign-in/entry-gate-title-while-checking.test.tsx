// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmEmailPage } from "./confirm-email-page";
import type * as PasswordModel from "./password-model";
import { TRY_AGAIN } from "./password-texts";
import type * as SignInModel from "./sign-in-model";
import { UnlockPage } from "./unlock-page";

const mocks = vi.hoisted(() => ({
  loadAuthMethods: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModel>()),
  postAuth: mocks.postAuth,
}));
vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof SignInModel>()),
  loadAuthMethods: mocks.loadAuthMethods,
}));
vi.mock("./turnstile", () => ({
  challengeToken: vi.fn(),
  useChallenge: () => ({
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  }),
}));

const READY = { emailPassword: true, google: true, turnstileSiteKey: "k" };

async function settle() {
  await act(async () => {
    await new Promise<void>((done) => {
      setTimeout(done, 0);
    });
  });
}

beforeEach(() => {
  mocks.loadAuthMethods.mockResolvedValue(READY);
  mocks.postAuth.mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState({}, "", "/");
});

describe.each([
  ["Confirmar e-mail", "/confirmar-email#token=tok", ConfirmEmailPage],
  ["Desbloquear", "/desbloquear#token=tok", UnlockPage],
] as const)("%s depois de Tentar novamente na abertura", (_, address, Page) => {
  it("o foco fica no título enquanto o link ainda é conferido", async () => {
    window.history.replaceState({}, "", address);
    mocks.loadAuthMethods.mockResolvedValueOnce(null);
    render(<Page />);
    await settle();
    const retry = screen.getByRole("button", { name: TRY_AGAIN });
    act(() => {
      retry.focus();
    });

    fireEvent.click(retry);
    await settle();

    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
  });
});
