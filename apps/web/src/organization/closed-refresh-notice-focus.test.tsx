// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RefreshFailedNotice } from "./closed-refresh-notice";
import {
  PANEL_REFRESH_FAILED_TEXT,
  PANEL_REFRESH_RETRY,
  PANEL_REFRESHING,
} from "./closed-store-model";

const OTHER_CONTROL = "Outro controle";
// a new callback on each draw, so that an effect that depends on it shows up
const newRefresh = () => () => undefined;

const screenWith = (reading: boolean, online = true) => (
  <>
    <RefreshFailedNotice
      online={online}
      onRefresh={newRefresh()}
      reading={reading}
    />
    <button type="button">{OTHER_CONTROL}</button>
  </>
);

const button = (name: string) => screen.getByRole("button", { name });

afterEach(cleanup);

describe("o aviso de que a loja encerrada não atualizou", () => {
  it("é anunciado como alerta", () => {
    render(screenWith(false));

    expect(screen.getByRole("alert").textContent).toContain(
      PANEL_REFRESH_FAILED_TEXT
    );
  });

  it("chega com o foco em Tentar novamente", () => {
    render(screenWith(false));

    expect(document.activeElement).toBe(button(PANEL_REFRESH_RETRY));
  });

  it("deixa o foco em quem a pessoa escolheu quando a tela é desenhada de novo", () => {
    const view = render(screenWith(false));
    button(OTHER_CONTROL).focus();

    view.rerender(screenWith(false));

    expect(document.activeElement).toBe(button(OTHER_CONTROL));
  });

  it("não puxa o foco de volta quando a leitura começa e termina", () => {
    const view = render(screenWith(false));
    button(OTHER_CONTROL).focus();

    view.rerender(screenWith(true));
    expect(button(PANEL_REFRESHING)).toBeTruthy();
    expect(document.activeElement).toBe(button(OTHER_CONTROL));

    view.rerender(screenWith(false));
    expect(document.activeElement).toBe(button(OTHER_CONTROL));
  });

  it("não puxa o foco de volta quando a conexão cai e volta", () => {
    const view = render(screenWith(false));
    button(OTHER_CONTROL).focus();

    view.rerender(screenWith(false, false));
    expect(document.activeElement).toBe(button(OTHER_CONTROL));

    view.rerender(screenWith(false));
    expect(document.activeElement).toBe(button(OTHER_CONTROL));
  });
});
