// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";
import { logoutDestination } from "../lib/sign-in-path";
import { ClosedStorePage } from "./closed-store-page";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), offlineBuild: false }));

vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return mocks.offlineBuild;
  },
}));
// the reads of the panel never answer: the foot, with the way out, is drawn in every state of them
vi.mock("../lib/orpc", () => {
  const never = () => new Promise(() => undefined);
  return { orpcClient: { organization: { listMine: never } } };
});
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...actual,
    browserConnection: { ...actual.browserConnection, fetch: mocks.fetch },
  };
});

const FAILED = "Não foi possível sair. Confira a conexão e tente novamente.";

const leaveButton = () => screen.getByRole("button", { name: "Sair" });

async function leave() {
  act(() => {
    leaveButton().focus();
  });
  await settleLateRead(() => leaveButton().click());
}

let assign: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.offlineBuild = false;
  assign = vi
    .spyOn(window.location, "assign")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Sair no rodapé da loja encerrada, sem uso offline", () => {
  it("encerra a sessão e leva à entrada, com a volta para a página", async () => {
    mocks.fetch.mockResolvedValue({ ok: true });
    render(<ClosedStorePage />);

    await leave();

    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" })
    );
    expect(assign).toHaveBeenCalledWith(
      logoutDestination({
        reason: "saiu",
        returnTo: `${window.location.pathname}${window.location.search}`,
      })
    );
  });

  it("uma falha de rede diz o que houve e mantém o botão", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ClosedStorePage />);

    await leave();

    expect(screen.getByRole("alert").textContent).toContain(FAILED);
    expect(leaveButton().hasAttribute("disabled")).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});
