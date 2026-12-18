// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    listeners,
    online: true,
  };
});

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () =>
    useSyncExternalStore(
      (listener) => {
        connection.listeners.add(listener);
        return () => connection.listeners.delete(listener);
      },
      () => connection.online
    ),
}));

const { ChartFailed: HomeChartFailed } = await import("./home-chart");
const { ChartFailed: ResultChartFailed } = await import(
  "../dashboard/result-chart"
);

const RETRY = "Tentar novamente";
const SENTENCE = /O gráfico abre quando a conexão voltar/;

function setOnline(online: boolean) {
  act(() => {
    connection.online = online;
    for (const listener of connection.listeners) {
      listener();
    }
  });
}

const retry = () => screen.getByRole("button", { name: RETRY });
const sentence = () => screen.getByText(SENTENCE);
const BACK = "A conexão voltou. O gráfico não abriu. Use “Tentar novamente”.";
const status = () => screen.getByRole("status");

describe("o gráfico que não abriu perde o botão com a conexão", () => {
  beforeEach(() => {
    connection.online = true;
  });
  afterEach(() => {
    cleanup();
    connection.listeners.clear();
  });

  for (const [screenName, ChartFailed] of [
    ["Início", HomeChartFailed],
    ["Resultado", ResultChartFailed],
  ] as const) {
    describe(screenName, () => {
      const mount = () =>
        render(
          <>
            <button id="outro" type="button">
              Outro
            </button>
            <main id="conteudo" tabIndex={-1}>
              <ChartFailed />
            </main>
          </>
        );

      it("com o foco no botão, a conexão cai e o foco vai à frase", () => {
        mount();
        act(() => retry().focus());
        expect(document.activeElement).toBe(retry());

        setOnline(false);

        expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
        expect(document.activeElement).toBe(sentence());
        expect(sentence().getAttribute("tabindex")).toBe("-1");
      });

      it("com o foco em outro controle, o foco não muda", () => {
        mount();
        const other = document.getElementById("outro");
        act(() => other?.focus());

        setOnline(false);

        expect(document.activeElement).toBe(other);
      });

      it("sem foco em nada, ninguém ganha foco", () => {
        mount();

        setOnline(false);

        expect(document.activeElement).toBe(document.body);
      });

      it("quem passou do botão para outro controle e depois perde a conexão fica onde está", () => {
        mount();
        const other = document.getElementById("outro");
        act(() => retry().focus());
        act(() => other?.focus());

        setOnline(false);

        expect(document.activeElement).toBe(other);
      });

      it("a conexão volta: o botão reaparece e o foco segue na mesma frase", () => {
        mount();
        act(() => retry().focus());
        setOnline(false);
        const focused = sentence();
        expect(document.activeElement).toBe(focused);

        setOnline(true);

        expect(retry()).toBeTruthy();
        expect(document.activeElement).toBe(focused);
        expect(document.activeElement).not.toBe(document.body);
        expect(focused.textContent).toContain("O gráfico não abriu.");
      });

      it("a conexão volta com o erro na tela: a região falada recebe o aviso e o foco não muda", () => {
        mount();
        act(() => retry().focus());
        setOnline(false);
        const focused = document.activeElement;
        expect(status().textContent).toBe("");

        setOnline(true);

        expect(status().textContent).toBe(BACK);
        expect(document.activeElement).toBe(focused);
      });

      it("o erro que abre já com conexão deixa a região falada vazia", () => {
        mount();

        expect(status().textContent).toBe("");
      });

      it("a conexão cai de novo: a região esvazia e a volta seguinte é falada outra vez", () => {
        mount();
        setOnline(false);
        setOnline(true);
        expect(status().textContent).toBe(BACK);

        setOnline(false);
        expect(status().textContent).toBe("");

        setOnline(true);
        expect(status().textContent).toBe(BACK);
      });

      it("o erro que abre sem conexão e a conexão volta: a região falada recebe o aviso", () => {
        connection.online = false;
        mount();
        expect(status().textContent).toBe("");

        setOnline(true);

        expect(status().textContent).toBe(BACK);
      });

      it("em StrictMode a região começa vazia e recebe o aviso só na volta", () => {
        render(
          <StrictMode>
            <ChartFailed />
          </StrictMode>
        );
        expect(status().textContent).toBe("");

        setOnline(false);
        expect(status().textContent).toBe("");

        setOnline(true);
        expect(status().textContent).toBe(BACK);
      });

      it("quem tirou o foco do botão para o corpo e depois perde a conexão fica no corpo", () => {
        mount();
        act(() => retry().focus());
        act(() => retry().blur());
        expect(document.activeElement).toBe(document.body);

        setOnline(false);

        expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
        expect(document.activeElement).toBe(document.body);
      });
    });
  }
});
