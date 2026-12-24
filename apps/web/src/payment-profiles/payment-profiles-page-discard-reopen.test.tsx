// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    paymentProfile: {
      // what `fetch` throws when the answer never came
      create: () => Promise.reject(new TypeError("Failed to fetch")),
      list: () => Promise.resolve({ profiles: [] }),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const ASK = "Descartar o que você preencheu?";
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };

afterEach(cleanup);

describe("Formas de receber, fechar para conferir com a pergunta de descarte aberta", {
  timeout: 20_000,
}, () => {
  it("abrir de novo volta com o digitado e o botão Criar, sem a pergunta", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(await screen.findByRole("button", NEW_PROFILE));
    fireEvent.change(await screen.findByLabelText("Nome da forma de receber"), {
      target: { value: "Boleto" },
    });
    await user.click(screen.getByRole("button", CREATE));
    const checkAndClose = await screen.findByRole("button", {
      name: "Fechar e conferir",
    });
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText(ASK)).toBeTruthy();

    await user.click(checkAndClose);
    await user.click(await screen.findByRole("button", NEW_PROFILE));

    const field = await screen.findByLabelText("Nome da forma de receber");
    expect((field as HTMLInputElement).value).toBe("Boleto");
    expect(screen.queryByText(ASK)).toBeNull();
    expect(screen.getByRole("button", CREATE)).toBeTruthy();
  });
});
