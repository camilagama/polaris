// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetEntryArtVisit } from "./entry-art";
import { SignInPage } from "./sign-in-page";
import { GOOGLE_RETRY, SIGN_IN_ENTERING } from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  google: {
    failure: null,
    start: vi.fn(),
    startedRef: { current: false },
    starting: false,
  },
  hasSession: vi.fn(),
  loadAuthMethods: vi.fn(),
}));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  hasSession: () => mocks.hasSession(),
  loadAuthMethods: () => mocks.loadAuthMethods(),
}));

vi.mock("./google-start", () => ({
  useGoogleStart: () => mocks.google,
}));

vi.mock("../organization/closed-stores-memory", () => ({
  clearClosedStores: vi.fn(),
}));

vi.mock("./email-sign-in-form", () => ({
  EmailSignInForm: ({ onSignedIn }: { onSignedIn: () => void }) => (
    <button data-testid="password-form" onClick={onSignedIn} type="button">
      senha aceita
    </button>
  ),
}));

// um botão que ignora `disabled` e `aria-disabled`: todo toque chega ao handler, e o que segura é o código da tela
vi.mock("@/ui/button", () => ({
  Button: ({
    "aria-disabled": _ariaDisabled,
    disabled: _disabled,
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { size?: string; variant?: string }) => (
    <button {...props} />
  ),
}));

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-26T12:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  forgetEntryArtVisit();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const { search } = window.location;
  vi.spyOn(window, "location", "get").mockReturnValue({
    replace: vi.fn(),
    search,
  } as unknown as Location);
  mocks.hasSession.mockReset().mockResolvedValue(false);
  mocks.loadAuthMethods.mockReset().mockResolvedValue({
    emailPassword: true,
    google: false,
    turnstileSiteKey: "k",
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SignInPage: a guarda de Tentar novamente", () => {
  it("o toque que chega ao handler durante Entrando… não faz nada", async () => {
    render(<SignInPage />);
    await settle();
    fireEvent.click(screen.getByTestId("password-form"));
    await settle();

    fireEvent.click(screen.getByRole("button", { name: GOOGLE_RETRY }));
    await settle();

    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
    expect(screen.queryByTestId("password-form")).toBeNull();
    expect(mocks.hasSession).toHaveBeenCalledTimes(1);
    expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(1);
  });
});
