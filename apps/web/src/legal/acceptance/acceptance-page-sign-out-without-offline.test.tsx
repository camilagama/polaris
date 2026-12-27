// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import { AcceptancePage } from "./acceptance-page";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), offlineBuild: false }));

vi.mock("../../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return mocks.offlineBuild;
  },
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    account: {
      legalStatus: () =>
        Promise.resolve({
          pending: [
            {
              changes: null,
              document: "terms",
              effectiveFrom: null,
              version: 3,
            },
          ],
        }),
    },
  },
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../lib/browser-connection")>();
  return {
    ...actual,
    browserConnection: {
      ...actual.browserConnection,
      fetch: mocks.fetch,
      isOnline: () => true,
    },
  };
});
vi.mock("../../app-shell/signed-in-email", () => ({
  useSignedInEmail: () => "ana@exemplo.com",
}));

const FAILED = "Não foi possível sair. Confira a conexão e tente novamente.";

const leaveButton = () => screen.getByRole("button", { name: "Sair" });

async function open() {
  await settleLateRead(() => {
    render(<AcceptancePage />);
  });
}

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

describe("Sair na tela de aceite, sem uso offline", () => {
  it("diz quem entrou, encerra a sessão e vai ao início", async () => {
    mocks.fetch.mockResolvedValue({ ok: true });
    await open();
    expect(screen.getByText("ana@exemplo.com")).toBeTruthy();

    await leave();

    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" })
    );
    expect(assign).toHaveBeenCalledWith("/");
  });

  it("uma falha de rede diz o que houve e mantém o botão", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await open();

    await leave();

    expect(screen.getByRole("alert").textContent).toContain(FAILED);
    expect(leaveButton().hasAttribute("disabled")).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});
