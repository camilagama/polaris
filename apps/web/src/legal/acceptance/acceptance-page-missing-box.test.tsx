// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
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
  ACCEPTANCE_CHECKBOX_MISSING,
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_SAVE_FAILED,
  ACCEPTANCE_SAVING,
} from "./acceptance-texts";

const PENDING = {
  pending: [
    { changes: null, document: "terms", effectiveFrom: null, version: 3 },
    { changes: null, document: "privacy", effectiveFrom: null, version: 2 },
  ],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", {
    assign: vi.fn(),
    pathname: "/aceite",
    replace: vi.fn(),
    search: "",
  });
  rpc.legalStatus.mockResolvedValue(PENDING);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rpc.acceptLegal.mockReset();
  rpc.legalStatus.mockReset();
});

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function open() {
  render(<AcceptancePage />);
  await settle();
  return screen.getByRole("checkbox");
}

async function press() {
  fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));
  await settle();
}

function describedBy(box: HTMLElement): string | null {
  const id = box.getAttribute("aria-describedby");
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}

describe("Aceitar e continuar sem marcar a caixa", () => {
  it("não envia nada, diz o que falta na própria caixa e põe o foco nela", async () => {
    const box = await open();

    await press();

    expect(rpc.acceptLegal).not.toHaveBeenCalled();
    // um só aviso, o do campo: o alerta da página tomaria o foco da caixa
    expect(screen.getByRole("alert").textContent).toBe(
      ACCEPTANCE_CHECKBOX_MISSING
    );
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(describedBy(box)).toBe(ACCEPTANCE_CHECKBOX_MISSING);
  });

  it("marcar a caixa tira o aviso e o estado de inválida", async () => {
    const box = await open();
    await press();
    expect(screen.getByRole("alert").textContent).toBe(
      ACCEPTANCE_CHECKBOX_MISSING
    );
    expect(box.getAttribute("aria-invalid")).toBe("true");

    fireEvent.click(box);

    expect(box.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText(ACCEPTANCE_CHECKBOX_MISSING)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box.getAttribute("aria-invalid")).toBeNull();
  });
});

describe("o aviso de que o aceite não foi registrado", () => {
  async function failOnce() {
    rpc.acceptLegal.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const box = await open();
    fireEvent.click(box);
    await press();
    expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_SAVE_FAILED);
    return box;
  }

  it("continua na tela quando a pessoa desmarca a caixa", async () => {
    const box = await failOnce();

    fireEvent.click(box);

    expect(box.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_SAVE_FAILED);
  });

  it("sai enquanto o novo envio está em curso", async () => {
    await failOnce();
    rpc.acceptLegal.mockImplementationOnce(() => new Promise(() => undefined));

    await press();

    expect(
      screen.getByRole("button", { name: ACCEPTANCE_SAVING })
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
