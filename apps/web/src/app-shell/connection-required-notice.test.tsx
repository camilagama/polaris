// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FORM_NOTICE_CLASS } from "@/ui/dialog-layout";
import {
  ConnectionRequiredDialogNotice,
  ConnectionRequiredSlot,
  connectionControlProps,
  connectionDialogReasonId,
  useConnectionNoticeForm,
} from "./connection-required-notice";
import { TabPanelScope } from "./screen-title";

const mocks = vi.hoisted(() => ({
  online: false,
  tryConnectionNow: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  tryConnectionNow: () => mocks.tryConnectionNow(),
  useConnectionOnline: () => mocks.online,
}));

const TITLE = "Sem conexão.";
const WITH_FORM =
  "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta.";
const WITHOUT_FORM =
  "Esta tela precisa de conexão. Ela carrega sozinha quando a conexão voltar.";
const NOTICE_ID = "connection-required-text";
const DIALOG_ID = "connection-required-dialog-text";

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function descriptionOf(id: string) {
  return document.getElementById(id);
}

function DeclaresForm({ form }: { form: boolean }) {
  useConnectionNoticeForm(form);
  return null;
}

beforeEach(() => {
  mocks.online = false;
  mocks.tryConnectionNow.mockReset();
  mocks.tryConnectionNow.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("ConnectionRequiredSlot: quando aparece", () => {
  it("com conexão não desenha nada; sem conexão desenha o aviso e some quando a conexão volta", () => {
    mocks.online = true;
    const { container, rerender } = render(<ConnectionRequiredSlot form />);
    expect(container.firstChild).toBeNull();

    mocks.online = false;
    rerender(<ConnectionRequiredSlot form />);
    const alert = screen.getByRole("status");
    expect(alert.textContent).toContain(TITLE);
    expect(screen.getByRole("button", { name: "Tentar agora" })).toBeTruthy();
    expect(alert.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITH_FORM);

    mocks.online = true;
    rerender(<ConnectionRequiredSlot form />);
    expect(container.firstChild).toBeNull();
  });
});

describe("ConnectionRequiredSlot: a frase", () => {
  it("diz que o digitado fica quando a tela tem formulário e que carrega sozinha quando não tem", () => {
    const { rerender } = render(<ConnectionRequiredSlot form />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITH_FORM);
    expect(descriptionOf(NOTICE_ID)?.textContent).not.toContain(WITHOUT_FORM);

    rerender(<ConnectionRequiredSlot form={false} />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);
    expect(descriptionOf(NOTICE_ID)?.textContent).not.toContain(WITH_FORM);
  });

  it("a tela que declara formulário troca a frase da rota e a volta ao sair", () => {
    render(<ConnectionRequiredSlot form={false} />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);

    const screenWithForm = render(<DeclaresForm form />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITH_FORM);

    screenWithForm.unmount();
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);
  });

  it("a tela que declara pode mudar de ideia sem sair", () => {
    render(<ConnectionRequiredSlot form />);
    const declaring = render(<DeclaresForm form={false} />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);

    declaring.rerender(<DeclaresForm form />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITH_FORM);

    declaring.rerender(<DeclaresForm form={false} />);
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);
  });

  it("a aba escondida não declara a frase", () => {
    render(<ConnectionRequiredSlot form={false} />);
    render(
      <TabPanelScope active={false}>
        <DeclaresForm form />
      </TabPanelScope>
    );
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);
  });

  it("a aba que fica ativa passa a declarar", () => {
    render(<ConnectionRequiredSlot form={false} />);
    const tab = render(
      <TabPanelScope active={false}>
        <DeclaresForm form />
      </TabPanelScope>
    );
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITHOUT_FORM);

    tab.rerender(
      <TabPanelScope active>
        <DeclaresForm form />
      </TabPanelScope>
    );
    expect(descriptionOf(NOTICE_ID)?.textContent).toContain(WITH_FORM);
  });
});

describe("ConnectionRequiredSlot: Tentar agora", () => {
  it("um clique tenta uma vez, vira Tentando… e ignora o segundo clique enquanto espera", async () => {
    const attempt = deferred();
    mocks.tryConnectionNow.mockReturnValue(attempt.promise);
    const user = userEvent.setup();
    render(<ConnectionRequiredSlot form />);

    await user.click(screen.getByRole("button", { name: "Tentar agora" }));
    const busy = screen.getByRole("button", { name: "Tentando…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);

    await user.click(busy);
    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);

    await act(async () => {
      attempt.resolve();
      await attempt.promise;
    });
    const idle = screen.getByRole("button", { name: "Tentar agora" });
    expect(idle.getAttribute("aria-busy")).toBe("false");
  });

  it("antes do clique o botão não está ocupado", () => {
    render(<ConnectionRequiredSlot form />);
    expect(
      screen
        .getByRole("button", { name: "Tentar agora" })
        .getAttribute("aria-busy")
    ).toBe("false");
  });
});

describe("connectionControlProps", () => {
  it("com conexão não muda o controle", () => {
    expect(connectionControlProps(true)).toEqual({});
    expect(connectionControlProps(true, DIALOG_ID)).toEqual({});
  });

  it("sem conexão aponta para a frase do aviso da casca e marca o controle como desligado", () => {
    expect(connectionControlProps(false)).toEqual({
      "aria-describedby": NOTICE_ID,
      "aria-disabled": true,
    });
  });

  it("sem conexão usa o motivo que o diálogo passa", () => {
    expect(connectionControlProps(false, connectionDialogReasonId)).toEqual({
      "aria-describedby": DIALOG_ID,
      "aria-disabled": true,
    });
  });

  it("o motivo do diálogo é outro id que o do aviso da casca", () => {
    expect(connectionDialogReasonId).toBe(DIALOG_ID);
    expect(connectionDialogReasonId).not.toBe(NOTICE_ID);
  });
});

describe("ConnectionRequiredDialogNotice", () => {
  it("com conexão não desenha nada", () => {
    const { container } = render(<ConnectionRequiredDialogNotice online />);
    expect(container.firstChild).toBeNull();
  });

  it("sem conexão diz a frase de quem tem formulário, sem o botão Tentar agora", () => {
    const { container } = render(
      <ConnectionRequiredDialogNotice online={false} />
    );
    expect(screen.getByRole("status").textContent).toContain(TITLE);
    expect(descriptionOf(DIALOG_ID)?.textContent).toBe(WITH_FORM);
    expect(screen.queryByRole("button", { name: "Tentar agora" })).toBeNull();
    expect((container.firstElementChild as HTMLElement).className).toBe(
      FORM_NOTICE_CLASS
    );
  });

  it("com um corpo próprio diz só ele, sob o mesmo título e o mesmo id", () => {
    render(
      <ConnectionRequiredDialogNotice online={false}>
        Salvar a meta precisa de conexão.
      </ConnectionRequiredDialogNotice>
    );
    expect(screen.getByRole("status").textContent).toContain(TITLE);
    expect(descriptionOf(DIALOG_ID)?.textContent).toBe(
      "Salvar a meta precisa de conexão."
    );
  });

  it("com o aviso da casca na página, cada frase tem o seu id e só um elemento o leva", () => {
    render(
      <>
        <ConnectionRequiredSlot form />
        <ConnectionRequiredDialogNotice online={false} />
      </>
    );
    expect(document.querySelectorAll(`[id="${NOTICE_ID}"]`)).toHaveLength(1);
    expect(document.querySelectorAll(`[id="${DIALOG_ID}"]`)).toHaveLength(1);
  });
});
