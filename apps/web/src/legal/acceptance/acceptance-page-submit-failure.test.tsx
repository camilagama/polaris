// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ acceptLegal: vi.fn(), legalStatus: vi.fn() }));

vi.mock("../../lib/orpc", () => ({ orpcClient: { account: rpc } }));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../../offline/runtime/logout-control", () => ({
  SignedInAs: () => null,
}));
vi.mock("../../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

import { AcceptancePage } from "./acceptance-page";
import {
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_OFFLINE,
  ACCEPTANCE_OPENING,
  ACCEPTANCE_SAVE_FAILED,
  ACCEPTANCE_SAVING,
  ACCEPTANCE_VERSION_CHANGED,
} from "./acceptance-texts";

const QUIET_MS = 60_000;
const PENDING = {
  pending: [
    { changes: null, document: "terms", effectiveFrom: null, version: 3 },
    { changes: null, document: "privacy", effectiveFrom: null, version: 2 },
  ],
};
const SENT = {
  documents: [
    { document: "terms", version: 3 },
    { document: "privacy", version: 2 },
  ],
};
const NEWER = {
  pending: [
    { changes: null, document: "terms", effectiveFrom: null, version: 4 },
    { changes: null, document: "privacy", effectiveFrom: null, version: 2 },
  ],
};

const FAILURES: ReadonlyArray<readonly [string, () => unknown]> = [
  ["500", () => ({ code: "INTERNAL_SERVER_ERROR", message: "x", status: 500 })],
  ["503", () => ({ code: "SERVICE_UNAVAILABLE", message: "x", status: 503 })],
  ["sem resposta", () => new TypeError("Failed to fetch")],
];

let onLine = true;
let assign: ReturnType<typeof vi.fn>;
let replace: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  assign = vi.fn();
  replace = vi.fn();
  vi.stubGlobal("location", {
    assign,
    pathname: "/aceite",
    replace,
    search: "?voltar=/sales/history",
  });
  rpc.legalStatus.mockResolvedValue(PENDING);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rpc.acceptLegal.mockReset();
  rpc.legalStatus.mockReset();
});

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function openAndTick() {
  render(<AcceptancePage />);
  await settle();
  const box = screen.getByRole("checkbox");
  fireEvent.click(box);
  expect(box.getAttribute("aria-checked")).toBe("true");
  return box;
}

async function press() {
  fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));
  await settle();
}

function held() {
  let resolve: (value: unknown) => void = () => undefined;
  rpc.acceptLegal.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  return {
    resolve: (value: unknown) => resolve(value),
  };
}

function expectFailureKept(box: HTMLElement, text: string) {
  expect(screen.getByRole("alert").textContent).toBe(text);
  expect(box.getAttribute("aria-checked")).toBe("true");
  const button = screen.getByRole("button", { name: ACCEPTANCE_CONTINUE });
  expect(button.hasAttribute("disabled")).toBe(false);
  expect(button.getAttribute("aria-busy")).toBeNull();
  expect(replace).not.toHaveBeenCalled();
}

describe("o envio do aceite dos termos quando falha", () => {
  describe.each(FAILURES)("com %s", (_name, failure) => {
    it("com conexão: diz que não deu para registrar, mantém a caixa e o botão e não reenvia sozinho", async () => {
      rpc.acceptLegal.mockRejectedValue(failure());
      const box = await openAndTick();

      await press();

      expectFailureKept(box, ACCEPTANCE_SAVE_FAILED);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(QUIET_MS);
      });
      expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
      expect(rpc.legalStatus).toHaveBeenCalledTimes(1);
    });

    it("sem conexão: diz que o aceite precisa de conexão e nem a volta dela reenvia", async () => {
      onLine = false;
      rpc.acceptLegal.mockRejectedValue(failure());
      const box = await openAndTick();

      await press();

      expectFailureKept(box, ACCEPTANCE_OFFLINE);
      onLine = true;
      await act(async () => {
        window.dispatchEvent(new Event("online"));
        await vi.advanceTimersByTimeAsync(QUIET_MS);
      });
      expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
      expect(rpc.legalStatus).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_OFFLINE);
    });
  });

  it("um novo toque depois da falha manda os mesmos documentos e versões; dando certo, segue para o destino e o aviso some", async () => {
    rpc.acceptLegal
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ pending: [] });
    await openAndTick();
    await press();
    expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_SAVE_FAILED);

    await press();

    expect(rpc.acceptLegal).toHaveBeenCalledTimes(2);
    expect(rpc.acceptLegal.mock.calls[0]?.[0]).toEqual(SENT);
    expect(rpc.acceptLegal.mock.calls[1]?.[0]).toEqual(SENT);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/sales/history");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(ACCEPTANCE_OPENING);
  });

  it("dois toques com o envio em curso fazem uma chamada só, e o botão diz que está registrando", async () => {
    const call = held();
    await openAndTick();

    fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));
    await settle();
    const busy = screen.getByRole("button", { name: ACCEPTANCE_SAVING });
    fireEvent.click(busy);
    fireEvent.click(busy);
    await settle();

    expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
    expect(busy.hasAttribute("disabled")).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      call.resolve({ pending: [] });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("o envio do formulário com o envio em curso (Enter) também não faz segunda chamada", async () => {
    held();
    await openAndTick();
    await press();
    expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);

    const form = screen.getByRole("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await settle();

    expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
    expect(
      within(form).getByRole("button", { name: ACCEPTANCE_SAVING })
    ).toBeTruthy();
  });

  describe.each([
    [
      "a resposta ainda traz documento pendente",
      () => {
        rpc.acceptLegal.mockResolvedValueOnce(NEWER);
      },
    ],
    [
      "o servidor recusa com legal_version_mismatch",
      () => {
        rpc.acceptLegal.mockRejectedValueOnce({
          code: "CONFLICT",
          data: { reason: "legal_version_mismatch" },
          message: "x",
          status: 409,
        });
      },
    ],
  ] as const)("quando %s", (_name, arrange) => {
    it("lê os termos de novo, a caixa volta desmarcada e avisa que a versão mudou", async () => {
      rpc.legalStatus
        .mockResolvedValueOnce(PENDING)
        .mockResolvedValueOnce(NEWER);
      arrange();
      await openAndTick();

      await press();

      expect(rpc.legalStatus).toHaveBeenCalledTimes(2);
      expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
      const box = screen.getByRole("checkbox");
      expect(box.getAttribute("aria-checked")).toBe("false");
      expect(screen.getByRole("alert").textContent).toBe(
        ACCEPTANCE_VERSION_CHANGED
      );
      expect(
        screen.getByText("Versão 4. Em vigor desde:", { exact: false })
      ).toBeTruthy();
      expect(replace).not.toHaveBeenCalled();
      expect(
        screen
          .getByRole("button", { name: ACCEPTANCE_CONTINUE })
          .hasAttribute("disabled")
      ).toBe(false);
    });
  });

  it("depois de a versão mudar, aceitar de novo manda a versão nova", async () => {
    rpc.legalStatus.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(NEWER);
    rpc.acceptLegal
      .mockResolvedValueOnce(NEWER)
      .mockResolvedValueOnce({ pending: [] });
    await openAndTick();
    await press();

    fireEvent.click(screen.getByRole("checkbox"));
    await press();

    expect(rpc.acceptLegal.mock.calls[1]?.[0]).toEqual({
      documents: [
        { document: "terms", version: 4 },
        { document: "privacy", version: 2 },
      ],
    });
    expect(replace).toHaveBeenCalledWith("/sales/history");
  });

  it("UNAUTHORIZED no envio vai à entrada com a volta para o aceite, sem alerta", async () => {
    rpc.acceptLegal.mockRejectedValue({
      code: "UNAUTHORIZED",
      message: "x",
      status: 401,
    });
    await openAndTick();

    await press();

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      "/entrar?motivo=sessao&voltar=/aceite%3Fvoltar%3D/sales/history"
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(ACCEPTANCE_OPENING);
    expect(rpc.acceptLegal).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });
});
