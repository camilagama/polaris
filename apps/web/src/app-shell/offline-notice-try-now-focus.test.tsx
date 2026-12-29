// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineNotice } from "./offline-notice";

const mocks = vi.hoisted(() => ({ tryConnectionNow: vi.fn() }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  tryConnectionNow: () => mocks.tryConnectionNow(),
}));

beforeEach(() => {
  mocks.tryConnectionNow.mockReset();
});

afterEach(cleanup);

describe("OfflineNotice: o foco de Tentar agora", () => {
  it("fica no mesmo botão, que segue alcançável, durante a tentativa e depois dela", async () => {
    let finish: () => void = () => undefined;
    const attempt = new Promise<undefined>((resolve) => {
      finish = () => resolve(undefined);
    });
    mocks.tryConnectionNow.mockReturnValue(attempt);
    const user = userEvent.setup();
    render(<OfflineNotice tryNow>Fica aqui.</OfflineNotice>);
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Tentar agora",
    });

    await user.tab();
    await user.keyboard("{Enter}");

    const busy = screen.getByRole<HTMLButtonElement>("button", {
      name: "Tentando…",
    });
    expect(busy).toBe(button);
    // A browser drops the focus of a button that becomes disabled.
    expect(busy.disabled).toBe(false);
    expect(document.activeElement).toBe(button);

    await act(async () => {
      finish();
      await attempt;
    });
    expect(screen.getByRole("button", { name: "Tentar agora" })).toBe(button);
    expect(document.activeElement).toBe(button);
  });
});
