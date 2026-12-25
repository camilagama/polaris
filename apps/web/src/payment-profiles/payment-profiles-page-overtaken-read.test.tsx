// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  /** The function the screen hands to `useConnectionReturn`: the test calls it when the connection "comes back". */
  onReturn: null as null | (() => void),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    server.onReturn = onReturn;
    return true;
  },
  workerAnswers: server.workerAnswers,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: vi.fn(),
      create: vi.fn(),
      list: server.list,
      restore: vi.fn(),
      update: vi.fn(),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";
const LOAD_ERROR = /Não foi possível carregar as formas de receber/;

const MAQUININHA: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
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

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

function connectionReturns() {
  return act(async () => {
    await Promise.resolve(server.onReturn?.());
  });
}

/**
 * The screen opens without a connection; the connection returns and that read fails too, and is left waiting for the
 * probe. `answer` delivers what the probe found.
 */
async function leaveAReadWaitingForTheProbe() {
  let answer: (answers: boolean) => void = () => undefined;
  server.list
    .mockRejectedValueOnce(noAnswer())
    .mockRejectedValueOnce(noAnswer());
  server.workerAnswers.mockResolvedValueOnce(false).mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    })
  );
  render(<PaymentProfilesPage />);
  await screen.findByText(NOT_LOADED_TEXT);
  await connectionReturns();
  expect(server.workerAnswers).toHaveBeenCalledTimes(2);
  return (answers: boolean) =>
    act(async () => {
      await Promise.resolve(answer(answers));
    });
}

describe("Formas de receber, uma leitura antiga que falha depois de outra mais nova", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.onReturn = null;
    server.workerAnswers.mockReset();
  });
  afterEach(cleanup);

  it.each([
    { answers: true, probe: "responde" },
    { answers: false, probe: "não responde" },
  ])(
    "a lista carregada fica, sem erro nem aviso, quando o Worker depois $probe",
    async ({ answers }) => {
      const answerProbe = await leaveAReadWaitingForTheProbe();
      server.list.mockResolvedValueOnce({ profiles: [MAQUININHA] });
      await connectionReturns();
      expect(screen.getByText("Maquininha")).toBeTruthy();

      await answerProbe(answers);

      expect(screen.getByText("Maquininha")).toBeTruthy();
      expect(screen.queryByText(LOAD_ERROR)).toBeNull();
      expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
    }
  );

  it.each([
    { answers: true, probe: "responde" },
    { answers: false, probe: "não responde" },
  ])(
    "o erro da leitura mais nova não muda quando o Worker depois $probe à antiga",
    async ({ answers }) => {
      const answerProbe = await leaveAReadWaitingForTheProbe();
      server.list.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
      await connectionReturns();
      const message = screen.getByText(LOAD_ERROR).textContent;

      await answerProbe(answers);

      expect(screen.getByText(LOAD_ERROR).textContent).toBe(message);
      expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
    }
  );
});
