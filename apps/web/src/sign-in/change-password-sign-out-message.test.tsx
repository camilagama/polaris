// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOutFailedMessage } from "../offline/runtime/logout-dependencies";
import type { LogoutFlowResult } from "../offline/runtime/logout-flow";
import type { EntryMethods } from "./entry-methods";
import { CHANGE_BUTTON, CHANGE_RECENT_BUTTON } from "./password-texts";

const flow = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  startLogout: vi.fn(),
}));
const postAuth = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));
vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { state: "loading" } satisfies EntryMethods,
    retry: vi.fn(),
  }),
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => ({}),
}));
vi.mock("../offline/runtime/logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/logout-dependencies")
  >()),
  logoutDependencies: () => Promise.resolve({}),
}));
vi.mock("../offline/runtime/logout-flow", () => flow);

const { ChangePasswordForm } = await import("./change-password-page");

const FAILED: LogoutFlowResult = { status: "sign_out_failed" };
const FAILURE_TEXTS = [signOutFailedMessage(true), signOutFailedMessage(false)];
const failureAlerts = () =>
  screen
    .queryAllByRole("alert")
    .filter((alert) => FAILURE_TEXTS.includes(alert.textContent ?? ""));
const failureParagraphs = () =>
  FAILURE_TEXTS.flatMap((text) => screen.queryAllByText(text));

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function mountRecentLoginRequired() {
  postAuth.mockResolvedValueOnce({
    body: null,
    code: "fresh_session_required",
    status: 403,
  });
  render(<ChangePasswordForm />);
  for (const [name, value] of [
    ["current-password", "Atual123!"],
    ["new-password", "Nova12345!"],
  ]) {
    fireEvent.change(
      document.querySelector(`input[name="${name}"]`) as HTMLInputElement,
      { target: { value } }
    );
  }
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: CHANGE_BUTTON }));
    await Promise.resolve();
  });
}

const signOutButton = () =>
  screen.getByRole("button", { name: CHANGE_RECENT_BUTTON });

// the browser lets go of a control that turns disabled; happy-dom keeps the focus on it, so it is let go of by hand
async function signOutFailing() {
  const button = signOutButton();
  flow.startLogout.mockImplementationOnce(() => {
    (document.activeElement as HTMLElement).blur();
    return Promise.resolve(FAILED);
  });
  act(() => {
    button.focus();
  });
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
  await settle();
  return button;
}

beforeEach(() => {
  flow.discardAndLeave.mockReset();
  flow.startLogout.mockReset();
  postAuth.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Trocar senha: a falha ao sair", () => {
  it("é anunciada num alerta que contém só a mensagem", async () => {
    await mountRecentLoginRequired();
    await signOutFailing();

    const paragraphs = failureParagraphs();
    expect(paragraphs).toHaveLength(1);
    expect(failureAlerts()[0]).toBe(paragraphs[0]);
    expect(failureAlerts()).toHaveLength(1);
  });

  it("devolve o foco ao botão de sair", async () => {
    await mountRecentLoginRequired();
    const button = await signOutFailing();

    expect(document.activeElement).toBe(button);
  });

  it("sem falha, não há alerta com a mensagem", async () => {
    await mountRecentLoginRequired();

    expect(failureParagraphs()).toHaveLength(0);
    expect(failureAlerts()).toHaveLength(0);
    expect(flow.startLogout).not.toHaveBeenCalled();
  });
});
