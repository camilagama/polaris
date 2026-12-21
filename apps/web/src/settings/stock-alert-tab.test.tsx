// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_DENIED_TEXT } from "../lib/rpc-error";
import { hasUnsentWork } from "../lib/unsent-work";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER_ORG = "0199c2d0-0000-7000-8000-00000000a002";
const KEY = `polaris.offline.stockSettings.${ORG}`;
const OTHER_KEY = `polaris.offline.stockSettings.${OTHER_ORG}`;
const ERROR_TEXT =
  "Informe um número inteiro de 1 a 9999, ou deixe vazio para não avisar.";

const server = vi.hoisted(() => ({
  get: vi.fn(),
  online: true,
  organizationId: "",
  save: vi.fn(),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => server.online,
  workerAnswers: server.workerAnswers,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: server.organizationId,
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { stockSettings: { get: server.get, save: server.save } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { StockAlertTab } = await import("./stock-alert-tab");

const FIELD = "Avisar quando restarem até";
const SAVE = { name: "Salvar alterações" };

async function openWith(lowStockThreshold: number | null) {
  server.get.mockResolvedValue({ lowStockThreshold });
  render(<StockAlertTab />);
  return (await screen.findByLabelText(FIELD)) as HTMLInputElement;
}

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

beforeEach(() => {
  localStorage.clear();
  server.online = true;
  server.organizationId = ORG;
  for (const mock of [server.get, server.save, server.workerAnswers]) {
    mock.mockReset();
  }
  server.workerAnswers.mockResolvedValue(false);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("o campo abre com o valor salvo", () => {
  it("com o limite salvo, mostra o número, o rótulo e a ajuda", async () => {
    const input = await openWith(3);

    expect(input.value).toBe("3");
    expect(screen.getByText("Deixe vazio para não avisar.")).toBeTruthy();
    expect(screen.getByText("unidades")).toBeTruthy();
    expect(server.get).toHaveBeenCalledWith(
      { organizationId: ORG },
      expect.anything()
    );
  });

  it("com o aviso desligado, o campo vem vazio", async () => {
    const input = await openWith(null);

    expect(input.value).toBe("");
  });

  it("o sufixo é 'unidade' só para 1 e acompanha o que se digita", async () => {
    const input = await openWith(1);
    expect(screen.getByText("unidade")).toBeTruthy();

    type(input, "2");
    expect(screen.getByText("unidades")).toBeTruthy();
    expect(screen.queryByText("unidade")).toBeNull();

    type(input, "1");
    expect(screen.getByText("unidade")).toBeTruthy();
  });
});

describe("a leitura deixa uma cópia no aparelho", () => {
  it("grava a cópia ao ler com conexão", async () => {
    await openWith(7);

    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":7}');
  });
});

describe("a validação fica no campo, sem chamar o servidor", () => {
  it.each(["0", "10000", "-1", "2,5", "abc"])(
    "recusa %j, foca o campo e deixa o digitado",
    async (typed) => {
      const input = await openWith(3);
      type(input, typed);

      fireEvent.click(screen.getByRole("button", SAVE));

      expect(screen.getByText(ERROR_TEXT)).toBeTruthy();
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(typed);
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(server.save).not.toHaveBeenCalled();
    }
  );

  it("mexer no campo tira o aviso de erro", async () => {
    const input = await openWith(3);
    type(input, "0");
    fireEvent.click(screen.getByRole("button", SAVE));
    expect(screen.getByText(ERROR_TEXT)).toBeTruthy();

    type(input, "4");

    expect(screen.queryByText(ERROR_TEXT)).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("o erro está ligado ao campo para o leitor de tela", async () => {
    const input = await openWith(3);
    type(input, "abc");
    fireEvent.click(screen.getByRole("button", SAVE));

    const error = screen.getByText(ERROR_TEXT).closest('[role="alert"]');
    expect(error?.id).toBeTruthy();
    expect(input.getAttribute("aria-describedby")).toContain(error?.id);
  });

  it.each([
    ["", null],
    ["1", 1],
    ["9999", 9999],
  ])("aceita %j e manda %j", async (typed, sent) => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: sent });
    const input = await openWith(3);
    type(input, typed);

    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() =>
      expect(server.save).toHaveBeenCalledWith({
        lowStockThreshold: sent,
        organizationId: ORG,
      })
    );
    expect(screen.queryByText(ERROR_TEXT)).toBeNull();
  });
});

describe("o resultado de salvar", () => {
  it("diz que o aviso está ligado, no alto, com o foco, e guarda a cópia", async () => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: 3 });
    const input = await openWith(null);
    type(input, "3");

    fireEvent.click(screen.getByRole("button", SAVE));

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain(
      "Aviso ligado: variantes com até 3 unidades aparecem como Baixo."
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(status.closest('[role="group"]'))
    );
    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":3}');
  });

  it("com 1, diz 'até 1 unidade'", async () => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: 1 });
    const input = await openWith(null);
    type(input, "1");

    fireEvent.click(screen.getByRole("button", SAVE));

    expect((await screen.findByRole("status")).textContent).toContain(
      "Aviso ligado: variantes com até 1 unidade aparecem como Baixo."
    );
  });

  it("com o campo vazio, diz que o aviso foi desligado", async () => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: null });
    const input = await openWith(3);
    type(input, "");

    fireEvent.click(screen.getByRole("button", SAVE));

    expect((await screen.findByRole("status")).textContent).toContain(
      "Aviso desligado."
    );
    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":null}');
  });

  it("a recusa do servidor aparece como alerta, com o foco, e o digitado fica", async () => {
    server.save.mockRejectedValue({ code: "FORBIDDEN" });
    const input = await openWith(3);
    type(input, "5");

    fireEvent.click(screen.getByRole("button", SAVE));

    const alert = await screen.findByText(ACCESS_DENIED_TEXT);
    expect(alert.closest('[role="alert"]')).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(alert.closest('[role="group"]'))
    );
    expect(input.value).toBe("5");
    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":3}');
  });

  it("mexer no campo tira o aviso do resultado", async () => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: 3 });
    const input = await openWith(null);
    type(input, "3");
    fireEvent.click(screen.getByRole("button", SAVE));
    await screen.findByRole("status");

    type(input, "4");

    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("enquanto salva", () => {
  it("o campo fica só leitura até o servidor responder", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server.save.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const input = await openWith(3);
    expect(input.readOnly).toBe(false);
    type(input, "5");

    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() => expect(input.readOnly).toBe(true));
    finish({ changed: true, lowStockThreshold: 5 });
    await screen.findByRole("status");
    expect(input.readOnly).toBe(false);
  });
});

describe("a troca de loja desenha o formulário de novo", () => {
  it("o digitado e o salvar em voo de uma loja não aparecem na outra", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server.save.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    server.get.mockImplementation(
      async ({ organizationId }: { organizationId: string }) => ({
        lowStockThreshold: organizationId === ORG ? 3 : 8,
      })
    );
    const view = render(<StockAlertTab />);
    const first = (await screen.findByLabelText(FIELD)) as HTMLInputElement;
    type(first, "5");
    fireEvent.click(screen.getByRole("button", SAVE));
    await waitFor(() => expect(first.readOnly).toBe(true));

    server.organizationId = OTHER_ORG;
    view.rerender(<StockAlertTab />);

    const second = (await screen.findByLabelText(FIELD)) as HTMLInputElement;
    expect(server.get).toHaveBeenLastCalledWith(
      { organizationId: OTHER_ORG },
      expect.anything()
    );
    expect(second.value).toBe("8");
    expect(second.readOnly).toBe(false);
    await act(() => {
      finish({ changed: true, lowStockThreshold: 5 });
      return Promise.resolve();
    });
    await waitFor(() =>
      expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":5}')
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(
      ((await screen.findByLabelText(FIELD)) as HTMLInputElement).value
    ).toBe("8");
    expect(localStorage.getItem(OTHER_KEY)).toBe('{"lowStockThreshold":8}');
  });
});

describe("sem conexão", () => {
  it("não grava e aponta para o aviso de conexão do shell", async () => {
    const input = await openWith(3);
    server.online = false;
    type(input, "5");

    const save = screen.getByRole("button", SAVE);
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(save.getAttribute("aria-describedby")).toBe(
      "connection-required-text"
    );
    fireEvent.click(save);

    expect(server.save).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":3}');
  });

  it("sem conexão ao abrir, não mostra campo nem erro de leitura: o shell diz que precisa de conexão", async () => {
    server.get.mockRejectedValue(new TypeError("Failed to fetch"));
    server.online = false;
    render(<StockAlertTab />);

    await waitFor(() => expect(server.workerAnswers).toHaveBeenCalled());

    expect(screen.queryByLabelText(FIELD)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("a leitura que falha", () => {
  it("diz o motivo, não mostra o campo e deixa tentar de novo", async () => {
    server.get.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
    render(<StockAlertTab />);

    expect(
      await screen.findByText(
        "Não foi possível carregar o aviso de estoque baixo."
      )
    ).toBeTruthy();
    expect(screen.queryByLabelText(FIELD)).toBeNull();
    server.get.mockResolvedValue({ lowStockThreshold: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(
      ((await screen.findByLabelText(FIELD)) as HTMLInputElement).value
    ).toBe("2");
  });
});

describe("a troca de versão espera o que foi digitado", () => {
  it("segura a troca só enquanto o campo difere do salvo, e solta ao salvar", async () => {
    server.save.mockResolvedValue({ changed: true, lowStockThreshold: 5 });
    const input = await openWith(3);
    expect(hasUnsentWork()).toBe(false);

    type(input, "5");
    expect(hasUnsentWork()).toBe(true);

    type(input, "3");
    expect(hasUnsentWork()).toBe(false);

    type(input, "5");
    fireEvent.click(screen.getByRole("button", SAVE));
    await screen.findByRole("status");
    expect(hasUnsentWork()).toBe(false);
  });
});

describe("o leitor de tela", () => {
  it("o título da aba é um h1 e o campo tem rótulo", async () => {
    await openWith(3);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Estoque"
    );
    expect(screen.getByRole("textbox", { name: FIELD })).toBeTruthy();
  });
});
