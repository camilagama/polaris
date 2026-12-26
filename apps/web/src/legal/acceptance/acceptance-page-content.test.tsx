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
  SignedInAs: () => <p>quem entrou e Sair</p>,
}));
vi.mock("../../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

import { AcceptancePage } from "./acceptance-page";
import {
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_FIRST_TIME,
  ACCEPTANCE_GO_ON,
  ACCEPTANCE_LOAD_FAILED,
  ACCEPTANCE_OFFLINE,
  ACCEPTANCE_OPENING,
  ACCEPTANCE_TITLE,
  ACCEPTANCE_WHAT_CHANGED,
} from "./acceptance-texts";

/** As duas esperas entre as três tentativas de uma leitura. */
const WAITS_MS = 1500 + 4000;
const TERMS = {
  changes: null,
  document: "terms",
  effectiveFrom: null,
  version: 3,
};
const PRIVACY = {
  changes: null,
  document: "privacy",
  effectiveFrom: null,
  version: 2,
};
const PENDING = { pending: [TERMS, PRIVACY] };

const TERMS_LINK = /^Ler os Termos de Uso/;
const PRIVACY_LINK = /^Ler a Política de Privacidade/;

let onLine = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  vi.stubGlobal("location", {
    assign: vi.fn(),
    pathname: "/aceite",
    replace: vi.fn(),
    search: "?voltar=/sales/history",
  });
  document.title = "Polaris";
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

async function open(waitMs = 0) {
  render(<AcceptancePage />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(waitMs);
  });
}

async function accept() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

function links(name: RegExp) {
  return screen
    .getAllByRole("link", { name })
    .map((link) => [link.getAttribute("href"), link.getAttribute("target")]);
}

describe("o que o aceite dos termos mostra", () => {
  it("a aba do navegador leva o nome da tela", async () => {
    await open();

    expect(document.title).toContain(ACCEPTANCE_TITLE);
  });

  it("o pedido vem com a frase do primeiro aceite e com quem entrou, para poder sair", async () => {
    await open();

    expect(screen.getByText(ACCEPTANCE_FIRST_TIME)).toBeTruthy();
    expect(screen.getByText("quem entrou e Sair")).toBeTruthy();
  });

  it("o que mudou aparece no documento que mudou", async () => {
    rpc.legalStatus.mockResolvedValue({
      pending: [
        { ...TERMS, changes: "O prazo de cancelamento mudou." },
        PRIVACY,
      ],
    });

    await open();

    const [terms] = screen.getAllByRole("listitem");
    if (!terms) {
      throw new Error("sem a linha dos Termos");
    }
    expect(within(terms).getByRole("link", { name: TERMS_LINK })).toBeTruthy();
    expect(
      within(terms).getByText("O prazo de cancelamento mudou.")
    ).toBeTruthy();
    expect(screen.getAllByText(ACCEPTANCE_WHAT_CHANGED)).toHaveLength(1);
  });

  it("cada documento tem um único link Ler, para o texto dele, em outra aba", async () => {
    await open();

    expect(links(TERMS_LINK)).toEqual([["/termos", "_blank"]]);
    expect(links(PRIVACY_LINK)).toEqual([["/privacidade", "_blank"]]);
    // nenhum link a mais no rodapé para os mesmos textos
    const all = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => href === "/termos" || href === "/privacidade");
    expect(all.sort()).toEqual(["/privacidade", "/termos"]);
  });

  it("os links que ficam sem a lista, durante a leitura, também abrem em outra aba", async () => {
    rpc.legalStatus.mockImplementation(() => new Promise(() => undefined));

    await open();

    expect(links(TERMS_LINK)).toEqual([["/termos", "_blank"]]);
    expect(links(PRIVACY_LINK)).toEqual([["/privacidade", "_blank"]]);
  });

  it("aceito o pedido, enquanto o app abre, os dois textos continuam à mão", async () => {
    rpc.acceptLegal.mockResolvedValue({ pending: [] });
    await open();

    await accept();

    const status = screen.getByRole("status");
    expect(status.textContent).toBe(ACCEPTANCE_OPENING);
    const main = within(screen.getByRole("main"));
    expect(main.getByRole("link", { name: TERMS_LINK })).toBeTruthy();
    expect(main.getByRole("link", { name: PRIVACY_LINK })).toBeTruthy();
  });

  it("sem nada a aceitar, o botão leva para onde a pessoa estava", async () => {
    rpc.legalStatus.mockResolvedValue({ pending: [] });

    await open();

    expect(
      screen.getByRole("link", { name: ACCEPTANCE_GO_ON }).getAttribute("href")
    ).toBe("/sales/history");
  });

  it("sem conexão, a falha da leitura diz que falta conexão", async () => {
    onLine = false;
    rpc.legalStatus.mockRejectedValue(new TypeError("Failed to fetch"));

    await open(WAITS_MS);

    expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_OFFLINE);
  });

  it("um erro do servidor não relê sozinho quando o aparelho avisa que a conexão voltou", async () => {
    rpc.legalStatus.mockRejectedValue({
      code: "SERVICE_UNAVAILABLE",
      status: 503,
    });
    await open(WAITS_MS);
    const reads = rpc.legalStatus.mock.calls.length;

    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(WAITS_MS);
    });

    expect(rpc.legalStatus).toHaveBeenCalledTimes(reads);
    expect(screen.getByRole("alert").textContent).toBe(ACCEPTANCE_LOAD_FAILED);
  });
});

describe("o aceite registrado e as outras abas", () => {
  it("outra aba que pedia o aceite para de pedir", async () => {
    vi.useRealTimers();
    // outra instância do módulo faz o papel da outra aba: só o canal entre abas as liga
    const thisTab = await import("../../lib/legal-acceptance");
    vi.resetModules();
    const otherTab = await import("../../lib/legal-acceptance");
    expect(otherTab).not.toBe(thisTab);
    otherTab.markLegalAcceptanceRequired();
    expect(otherTab.isLegalAcceptanceRequired()).toBe(true);
    rpc.acceptLegal.mockResolvedValue({ pending: [] });
    render(<AcceptancePage />);
    fireEvent.click(await screen.findByRole("checkbox"));

    fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));

    await vi.waitFor(() =>
      expect(otherTab.isLegalAcceptanceRequired()).toBe(false)
    );
  });
});
