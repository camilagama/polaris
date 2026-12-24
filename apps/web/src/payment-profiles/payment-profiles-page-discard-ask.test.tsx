// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const ASK = "Descartar o que você preencheu?";
const CANCEL = { name: "Cancelar" };

async function typeNewName(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Nova forma de receber" })
  );
  const field = await screen.findByLabelText("Nome da forma de receber");
  fireEvent.change(field, { target: { value: "Boleto" } });
  return field as HTMLInputElement;
}

afterEach(cleanup);

describe("Formas de receber, formulário com algo digitado", {
  timeout: 20_000,
}, () => {
  it("Cancelar pergunta antes e leva o foco a Continuar editando", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await typeNewName(user);

    await user.click(screen.getByRole("button", CANCEL));

    expect(screen.getByText(ASK)).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Continuar editando" })
      )
    );
  });

  it("apagar o que foi digitado tira a pergunta de descarte", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    const field = await typeNewName(user);
    await user.click(screen.getByRole("button", CANCEL));
    expect(screen.getByText(ASK)).toBeTruthy();

    fireEvent.change(field, { target: { value: "" } });

    expect(screen.queryByText(ASK)).toBeNull();
    expect(screen.getByRole("button", CANCEL)).toBeTruthy();
  });

  it("tocar no véu não fecha o formulário", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    const field = await typeNewName(user);
    const veil = document.querySelector('[data-slot="dialog-overlay"]');

    await user.click(veil as HTMLElement);

    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe("Boleto");
  });
});
