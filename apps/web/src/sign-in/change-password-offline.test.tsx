// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionRequiredSlot } from "../app-shell/connection-required-notice";
import type { AuthAnswer } from "./password-model";
import {
  CHANGE_BUTTON,
  CHANGE_DONE,
  CHANGE_UNCONFIRMED,
} from "./password-texts";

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

const CURRENT = "Atual123!";
const NEXT = "Nova12345!";

const answer = (status: number): AuthAnswer => ({
  body: null,
  code: null,
  status,
});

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

const submitButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: CHANGE_BUTTON });

function renderForm() {
  render(
    <>
      <ConnectionRequiredSlot form />
      <ChangePasswordForm />
    </>
  );
  fireEvent.change(field("current-password"), { target: { value: CURRENT } });
  fireEvent.change(field("new-password"), { target: { value: NEXT } });
  return userEvent.setup();
}

beforeEach(() => {
  connection.online = true;
  postAuth.mockReset();
});

afterEach(cleanup);

describe("Trocar senha sem conexão", () => {
  it("não envia por toque nem Enter, aponta para o aviso da tela e guarda o digitado", async () => {
    postAuth.mockResolvedValue(answer(500));
    const user = renderForm();
    setOnline(false);

    await user.click(submitButton());
    submitButton().focus();
    await user.keyboard("{Enter}");
    await user.type(field("current-password"), "{Enter}");
    await act(async () => {
      fireEvent.submit(
        field("current-password").closest("form") as HTMLFormElement
      );
      await Promise.resolve();
    });

    expect(postAuth).not.toHaveBeenCalled();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
    expect(submitButton().getAttribute("aria-disabled")).toBe("true");
    expect(submitButton().disabled).toBe(false);
    const [reason] = (
      submitButton().getAttribute("aria-describedby") ?? ""
    ).split(" ");
    expect(document.getElementById(reason ?? "")?.textContent).toContain(
      "Esta tela precisa de conexão."
    );
    expect(field("current-password").value).toBe(CURRENT);
    expect(field("new-password").value).toBe(NEXT);
  });

  it("com a conexão de volta envia o que estava digitado", async () => {
    postAuth.mockResolvedValue(answer(200));
    const user = renderForm();
    setOnline(false);
    await user.click(submitButton());

    setOnline(true);
    expect(submitButton().getAttribute("aria-disabled")).toBeNull();
    await user.click(submitButton());

    expect(postAuth).toHaveBeenCalledExactlyOnceWith(
      "/api/auth/change-password",
      { currentPassword: CURRENT, newPassword: NEXT }
    );
    expect(await screen.findByText(CHANGE_DONE)).toBeTruthy();
  });

  it("o pedido que saiu com conexão e ficou sem resposta continua em dúvida", async () => {
    let reply: (value: AuthAnswer) => void = () => undefined;
    postAuth.mockReturnValue(
      new Promise<AuthAnswer>((resolve) => {
        reply = resolve;
      })
    );
    const user = renderForm();

    await user.click(submitButton());
    setOnline(false);
    await act(async () => {
      reply(answer(500));
      await Promise.resolve();
    });

    expect(postAuth).toHaveBeenCalledOnce();
    expect(screen.getByText(CHANGE_UNCONFIRMED)).toBeTruthy();
  });
});
