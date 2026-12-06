// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineNotice } from "./offline-notice";

const mocks = vi.hoisted(() => ({ tryConnectionNow: vi.fn() }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  tryConnectionNow: () => mocks.tryConnectionNow(),
}));

beforeEach(() => {
  mocks.tryConnectionNow.mockReset();
  mocks.tryConnectionNow.mockResolvedValue(undefined);
});

afterEach(cleanup);

const IDLE_BUTTON = /<button(?=[^>]*type="button")(?=[^>]*aria-busy="false")/;
const TITLE = /data-slot="alert-title"[^>]*>Sem conexão\.</;
const WARNING_TONE =
  /class="[^"]*border-warning\/30 bg-warning\/10[^"]*" data-slot="alert" role="status"/;

describe("OfflineNotice", () => {
  it("abre sempre com o título Sem conexão., com o ícone de nuvem cortada escondido do leitor de tela", () => {
    const markup = renderToStaticMarkup(
      <OfflineNotice>Cadastrar funciona.</OfflineNotice>
    );
    expect(markup).toMatch(TITLE);
    expect(markup).toContain("lucide-cloud-off");
    expect(markup).toContain('aria-hidden="true"');
  });

  it("é um aviso de tom warning e leva o corpo da tela como descrição", () => {
    const markup = renderToStaticMarkup(
      <OfflineNotice>
        Veja <a href="/attention">Pendências</a>.
      </OfflineNotice>
    );
    expect(markup).toMatch(WARNING_TONE);
    expect(markup).toContain('data-slot="alert-description"');
    expect(markup).toContain('<a href="/attention">Pendências</a>');
  });

  it("só leva id quando a tela passa um", () => {
    expect(
      renderToStaticMarkup(<OfflineNotice id="offline-x">Corpo.</OfflineNotice>)
    ).toContain('id="offline-x"');
    expect(
      renderToStaticMarkup(<OfflineNotice>Corpo.</OfflineNotice>)
    ).not.toContain(" id=");
  });

  it("sem tryNow a descrição é simples e não tem botão", () => {
    const markup = renderToStaticMarkup(
      <OfflineNotice>Cadastrar funciona.</OfflineNotice>
    );
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("Tentar agora");
    expect(markup).not.toContain("grid justify-items-start");
  });

  it("com tryNow a peça desenha Tentar agora depois do texto, em outline sm, e empilha a descrição", () => {
    const markup = renderToStaticMarkup(
      <OfflineNotice tryNow>Fica aqui.</OfflineNotice>
    );
    expect(markup).toMatch(IDLE_BUTTON);
    expect(markup).toContain("h-ctl-sm");
    expect(markup).toContain("border-border bg-card");
    expect(markup).toContain("grid justify-items-start");
    expect(markup.indexOf("Fica aqui.")).toBeLessThan(
      markup.indexOf("Tentar agora")
    );
    expect(markup).toContain(">Tentar agora</button>");
  });

  it("com tryNow o clique tenta uma vez, vira Tentando… e ignora o segundo clique até a tentativa acabar", async () => {
    let finish: () => void = () => undefined;
    const attempt = new Promise<undefined>((resolve) => {
      finish = () => resolve(undefined);
    });
    mocks.tryConnectionNow.mockReturnValue(attempt);
    const user = userEvent.setup();
    render(<OfflineNotice tryNow>Fica aqui.</OfflineNotice>);

    await user.click(screen.getByRole("button", { name: "Tentar agora" }));
    const busy = screen.getByRole("button", { name: "Tentando…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);

    await user.click(busy);
    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish();
      await attempt;
    });
    expect(
      screen
        .getByRole("button", { name: "Tentar agora" })
        .getAttribute("aria-busy")
    ).toBe("false");
  });
});
