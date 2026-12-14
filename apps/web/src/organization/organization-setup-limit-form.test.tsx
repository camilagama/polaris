// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { OrganizationSetup } from "./organization-setup";

const api = vi.hoisted(() => ({ createInitial: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { organization: { createInitial: api.createInitial } },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    read: () => Promise.resolve({ body: null, status: 401 }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the first access refused by the ceiling of closed stores", () => {
  it("shows the text of the ceiling in the alert of the form", async () => {
    api.createInitial.mockRejectedValue(
      Object.assign(new Error("organization_limit_reached"), {
        code: "CONFLICT",
        data: { reason: "organization_limit_reached" },
        status: 409,
      })
    );
    const onOpened = vi.fn();
    const user = userEvent.setup();
    render(<OrganizationSetup onOpened={onOpened} />);

    await user.type(screen.getByLabelText("Nome da loja"), "Loja Nova");
    await user.click(screen.getByRole("button", { name: "Abrir loja" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      `Sua conta já tem duas lojas encerradas e não pode abrir outra agora. Uma vaga abre quando uma delas for apagada de vez. Dúvidas: ${SUPPORT_EMAIL}.`
    );
    expect(alert.textContent).not.toContain("não abriu sozinha");
    expect(onOpened).not.toHaveBeenCalled();
  });
});
