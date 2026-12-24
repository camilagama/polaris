// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  /** The function the screen hands to `useConnectionReturn`: the test calls it when the connection "comes back". */
  onReturn: null as null | (() => void),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    server.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { paymentProfile: server },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

const { PaymentProfilesPage, SAVE_NOT_CONFIRMED_TEXT } = await import(
  "./payment-profiles-page"
);

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NAME_FIELD = "Nome da forma de receber";
const NEW_PROFILE = { name: "Nova forma de receber" };
const MENU = { name: "Mais ações para Maquininha" };
const ARCHIVE = { name: "Arquivar forma de receber Maquininha" };
const RETRY = { name: "Tentar novamente" };
const ARCHIVED_NOTICE = "Forma de receber “Maquininha” arquivada.";

const MAQUININHA: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "org-a",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};
const LINK: PaymentProfileReadModel = {
  ...MAQUININHA,
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
};

const noAnswer = () => new TypeError("Failed to fetch");
const never = () => new Promise(() => undefined);

async function archive(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", MENU));
  await user.click(await screen.findByRole("menuitem", ARCHIVE));
}

async function settle() {
  await act(async () => {
    await new Promise<void>((done) => setImmediate(done));
  });
}

beforeEach(() => {
  server.archive.mockReset();
  server.create.mockReset();
  server.list.mockReset();
  server.list.mockResolvedValue({ profiles: [MAQUININHA] });
  server.onReturn = null;
});
afterEach(cleanup);

describe("Formas de receber ao ler a lista de novo", {
  timeout: 20_000,
}, () => {
  it("a lista continua na tela enquanto é relida", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [MAQUININHA] })
      .mockImplementation(never);
    server.archive.mockResolvedValue({ changed: true, profile: MAQUININHA });
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);

    await archive(user);

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await settle();
    expect(screen.queryByRole("button", MENU)).not.toBeNull();
  });

  it("uma leitura antiga que chega depois não apaga o que a nova trouxe", async () => {
    let answerOld: (value: unknown) => void = () => undefined;
    server.list
      .mockResolvedValueOnce({ profiles: [MAQUININHA] })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerOld = resolve;
          })
      )
      .mockResolvedValue({ profiles: [MAQUININHA, LINK] });
    server.create.mockRejectedValueOnce(noAnswer());
    render(<PaymentProfilesPage />);
    fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Link de pagamento" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Criar forma de receber" })
    );
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await screen.findByText(SAVE_NOT_CONFIRMED_TEXT);

    act(() => server.onReturn?.());
    await screen.findByText("Link de pagamento", { selector: "p" });
    await act(async () => {
      answerOld({ profiles: [MAQUININHA] });
      await Promise.resolve();
    });

    expect(
      screen.queryByText("Link de pagamento", { selector: "p" })
    ).not.toBeNull();
  });

  it("arquivar o que já estava arquivado não oferece Desfazer", async () => {
    server.archive.mockResolvedValue({ changed: false, profile: MAQUININHA });
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);

    await archive(user);

    expect(await screen.findByText(ARCHIVED_NOTICE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("quem já saiu de Tentar novamente não é puxado ao título quando a lista volta sozinha", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [MAQUININHA] })
      .mockRejectedValueOnce({ code: "BAD_REQUEST", status: 400 })
      .mockResolvedValue({ profiles: [MAQUININHA] });
    server.archive.mockRejectedValueOnce(noAnswer());
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await archive(user);
    const retry = await screen.findByRole("button", RETRY);
    await settle();
    act(() => retry.focus());
    act(() => retry.blur());
    expect(document.activeElement).toBe(document.body);

    act(() => server.onReturn?.());

    await screen.findByText("Maquininha");
    await settle();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Formas de receber com algo digitado e não salvo", {
  timeout: 20_000,
}, () => {
  it("a tela avisa que há trabalho não enviado, para a versão nova não recarregar por cima", async () => {
    render(<PaymentProfilesPage />);
    fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
    const name = await screen.findByLabelText(NAME_FIELD);
    expect(hasUnsentWork()).toBe(false);

    fireEvent.change(name, { target: { value: "Boleto" } });

    expect(hasUnsentWork()).toBe(true);
  });
});
