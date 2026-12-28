// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionRequiredSlot } from "../app-shell/connection-required-notice";
import { CHANGE_BUTTON, changePausedText } from "./password-texts";

const postAuth = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  online: true,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("../lib/browser-connection", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    connection.listeners.add(listener);
    return () => connection.listeners.delete(listener);
  };
  return {
    ...(await importOriginal<typeof import("../lib/browser-connection")>()),
    useConnectionOnline: () =>
      useSyncExternalStore(subscribe, () => connection.online),
  };
});

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));

vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => ({ blocked: null, busy: false, message: null }),
}));

vi.mock("../offline/logout-dialog", () => ({
  LogoutDialog: () => null,
}));

const { ChangePasswordForm } = await import("./change-password-page");

function setOnline(online: boolean) {
  act(() => {
    connection.online = online;
    for (const listener of connection.listeners) {
      listener();
    }
  });
}

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;

const submitButton = () => screen.getByRole("button", { name: CHANGE_BUTTON });

const reason = () =>
  document.getElementById(
    submitButton().getAttribute("aria-describedby") ?? ""
  );

afterEach(cleanup);

describe("Trocar senha com a pausa por tentativas e sem conexão", () => {
  it("o botão aponta para o aviso de sem conexão e, de volta a conexão, para o alerta da pausa", async () => {
    postAuth.mockResolvedValue({
      body: { retryAfterSeconds: 900 },
      code: "auth_login_locked",
      status: 429,
    });
    const user = userEvent.setup();
    render(
      <>
        <ConnectionRequiredSlot form />
        <ChangePasswordForm />
      </>
    );
    fireEvent.change(field("current-password"), {
      target: { value: "Atual123!" },
    });
    fireEvent.change(field("new-password"), {
      target: { value: "Nova12345!" },
    });
    await user.click(submitButton());
    const pauseAlert = screen.getByRole("alert");
    expect(pauseAlert.textContent).toContain(changePausedText(15));

    setOnline(false);

    expect(reason()?.textContent).toContain("Esta tela precisa de conexão.");
    expect(pauseAlert.isConnected).toBe(true);

    setOnline(true);

    expect(reason()).toBe(pauseAlert);
    expect(submitButton().getAttribute("aria-disabled")).toBe("true");
  });
});
