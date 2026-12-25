// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeatmapTip } from "@/ui/charts/on-demand";
import { addDays } from "./home-model";
import { rhythmPeriod } from "./home-rhythm-model";
import type { HomeFigures } from "./use-home";

type OnRead = (index: number | null, touch?: boolean) => void;

const state = vi.hoisted(() => ({
  failed: false,
  hidden: false,
  onRead: null as unknown,
}));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

// the drawing is a chunk of its own: here it is a box that shows the tooltip it is given and keeps how it reads a day
vi.mock("@/ui/charts/on-demand", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/charts/on-demand")>()),
  OnDemandHeatmap: ({
    onRead,
    tip,
  }: {
    onRead: OnRead;
    tip: HeatmapTip | null;
  }) => {
    state.onRead = onRead;
    return (
      <div data-testid="map">
        {tip ? (
          <div data-testid="tip">
            {[tip.title, ...tip.rows.map((row) => row.value)].join(" | ")}
          </div>
        ) : null}
      </div>
    );
  },
  useHeatmapFailed: () => state.failed,
}));

const { RhythmBlock } = await import("./home-rhythm");

// Friday `23/10/2026` is the day of index 180 of the 26 weeks
const TODAY = "2026-10-23";
const TODAY_INDEX = 180;
const DIGIT_AMOUNT = /R\$\s?\d/;

/** The observers of size made by the screen: `resize` gives the box a new width and tells them. */
const box = { observers: [] as Array<() => void>, width: 0 };

class Observer {
  private readonly changed: () => void;
  constructor(changed: () => void) {
    this.changed = changed;
  }
  disconnect() {
    box.observers = box.observers.filter((other) => other !== this.changed);
  }
  observe() {
    box.observers.push(this.changed);
  }
  unobserve() {
    // the fake keeps nothing to let go of
  }
}

function resize(width: number) {
  box.width = width;
  act(() => {
    for (const changed of box.observers) {
      changed();
    }
  });
}

function series() {
  const { from, to } = rhythmPeriod(TODAY);
  const net: string[] = [];
  const count: number[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const sold = date.endsWith("-27");
    net.push(sold ? "541.19" : "0.00");
    count.push(sold ? 4 : 0);
  }
  return { count, from, net };
}

/** The month up to today with no sale before today: without every day of it the map waits for the series. */
function figuresOf(todayNet: string, todayCount: number) {
  const daily: Array<{ date: string; netSales: string; salesCount: number }> =
    [];
  for (
    let date = `${TODAY.slice(0, 7)}-01`;
    date < TODAY;
    date = addDays(date, 1)
  ) {
    daily.push({ date, netSales: "0.00", salesCount: 0 });
  }
  daily.push({ date: TODAY, netSales: todayNet, salesCount: todayCount });
  return { month: { daily }, today: TODAY } as unknown as HomeFigures;
}

const READY = { data: series(), status: "ready" } as const;
const NO_RETRY = () => undefined;

const block = (figures = figuresOf("320.10", 2)) => (
  <RhythmBlock figures={figures} onRetry={NO_RETRY} source={READY} />
);

const control = () =>
  screen.getByRole<HTMLInputElement>("slider", {
    name: "Dia do mapa de vendas",
  });
const said = () => control().getAttribute("aria-valuetext") ?? "";
const shownTip = () => screen.queryByTestId("tip")?.textContent ?? null;
const read = (index: number | null, touch?: boolean) =>
  act(() => (state.onRead as OnRead)(index, touch));
const press = (key: string) => fireEvent.keyDown(control(), { key });
const focus = () => act(() => control().focus());

beforeEach(() => {
  state.failed = false;
  state.hidden = false;
  box.observers = [];
  box.width = 0;
  vi.stubGlobal("ResizeObserver", Observer);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: box.width }) as DOMRect
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("o mapa acompanha a largura do cartão", () => {
  it("estreitando o cartão, passa a mostrar menos semanas", () => {
    render(block());
    expect(control().max).toBe(String(TODAY_INDEX));
    resize(300);
    expect(control().max).toBe(String(17 * 7 + 5));
  });

  it("com o mapa mudando de tamanho, o dia lido pelo dedo é esquecido", () => {
    render(block());
    read(10, true);
    expect(shownTip()).not.toBeNull();
    resize(300);
    expect(shownTip()).toBeNull();
  });

  it("com o mapa mudando de tamanho, o dia lido pelo teclado é esquecido", () => {
    render(block());
    focus();
    press("Home");
    expect(shownTip()).not.toBeNull();
    resize(300);
    expect(shownTip()).toBeNull();
    expect(control().value).toBe(control().max);
  });
});

describe("o teclado do mapa", () => {
  it("a seta para a esquerda volta uma semana", () => {
    render(block());
    focus();
    press("ArrowLeft");
    expect(control().value).toBe(String(TODAY_INDEX - 7));
    expect(said()).toContain("16/10");
  });

  it("Home vai ao primeiro dia do mapa", () => {
    render(block());
    focus();
    press("Home");
    expect(control().value).toBe("0");
    expect(said()).toContain("26/04");
  });

  it("antes do primeiro dia não há para onde ir", () => {
    render(block());
    focus();
    press("Home");
    press("ArrowUp");
    expect(said()).toContain("26/04");
    expect(shownTip()).toContain("26/04");
  });

  it("depois de hoje não há para onde ir", () => {
    render(block());
    focus();
    press("ArrowDown");
    expect(shownTip()).toContain("23/10");
  });

  it("as teclas do mapa não rolam a página, e as outras passam", () => {
    render(block());
    focus();
    expect(press("ArrowUp")).toBe(false);
    expect(press("Tab")).toBe(true);
  });

  it("o dia ajustado antes de o foco chegar continua lido quando ele chega", () => {
    render(block());
    // an assistive technology can set the value of a range without moving the focus to it first
    fireEvent.change(control(), { target: { value: "10" } });
    focus();
    expect(control().value).toBe("10");
    expect(said()).toContain("06/05");
  });

  it("Escape fecha a dica do dia", () => {
    render(block());
    focus();
    expect(shownTip()).not.toBeNull();
    press("Escape");
    expect(shownTip()).toBeNull();
  });

  it("sair do controle fecha a dica do dia", () => {
    render(block());
    focus();
    expect(shownTip()).not.toBeNull();
    act(() => control().blur());
    expect(shownTip()).toBeNull();
  });
});

describe("o dia lido pelo dedo e pelo ponteiro", () => {
  it("o controle diz o mesmo dia que a dica", () => {
    render(block());
    read(0);
    expect(shownTip()).toContain("26/04");
    expect(said()).toContain("26/04");
    expect(control().value).toBe("0");
  });

  it("o dia tocado continua lido quando o dedo sai da tela", () => {
    render(block());
    read(0, true);
    read(null);
    expect(shownTip()).toContain("26/04");
  });

  it("o passar do mesmo dedo pelo mapa não desfaz o dia tocado", () => {
    render(block());
    read(0, true);
    read(0);
    read(null);
    expect(shownTip()).toContain("26/04");
  });

  it("depois de um toque, o mouse volta a fechar a dica ao sair do mapa", () => {
    render(block());
    read(0, true);
    read(1);
    expect(shownTip()).toContain("27/04");
    read(null);
    expect(shownTip()).toBeNull();
  });

  it("tocar de novo no mapa não fecha a dica", () => {
    render(block());
    read(0, true);
    fireEvent.pointerDown(screen.getByTestId("map"));
    expect(shownTip()).toContain("26/04");
  });

  it("tocar fora do mapa fecha a dica", () => {
    render(block());
    read(0, true);
    expect(shownTip()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(shownTip()).toBeNull();
  });
});

describe("o mapa com os valores escondidos", () => {
  it("a dica do dia não mostra o valor", () => {
    state.hidden = true;
    render(block());
    focus();
    expect(shownTip()).toContain("R$ ••••");
    expect(shownTip()).not.toMatch(DIGIT_AMOUNT);
  });

  it("a ajuda (i) não mostra as faixas em reais", () => {
    state.hidden = true;
    render(block());
    fireEvent.click(
      screen.getByRole("button", { name: "Sobre Ritmo de vendas" })
    );
    const help = screen.getByRole("dialog").textContent ?? "";
    expect(help).toContain("R$ ••••");
    expect(help).not.toMatch(DIGIT_AMOUNT);
  });
});

describe("quando o desenho do mapa não abre", () => {
  const table = () =>
    document
      .querySelector("[data-chart-data-table]")
      ?.getAttribute("data-chart-data-table");

  it("a tabela dos dias aparece no lugar", () => {
    state.failed = true;
    render(block());
    expect(table()).toBe("visible");
  });

  it("com o desenho aberto ela fica invisível", () => {
    render(block());
    expect(table()).toBe("hidden");
  });
});

describe("os números do dia no mapa", () => {
  it("acompanham a venda de hoje sem a série ser lida de novo", () => {
    const view = render(block());
    expect(said()).toContain("R$ 320,10");
    view.rerender(block(figuresOf("999.00", 3)));
    expect(said()).toContain("R$ 999,00");
  });
});

describe("a falha ao ler o ritmo", () => {
  const failed = (retryable: boolean) => (
    <RhythmBlock
      figures={figuresOf("0.00", 0)}
      onRetry={NO_RETRY}
      source={{ retryable, status: "error" }}
    />
  );
  const retry = () =>
    screen.queryByRole("button", { name: "Tentar novamente" });

  it("oferece tentar de novo quando adianta", () => {
    render(failed(true));
    expect(retry()).not.toBeNull();
  });

  it("não oferece quando não adianta", () => {
    render(failed(false));
    expect(screen.getByRole("alert").textContent).toContain(
      "Não foi possível carregar o ritmo de vendas."
    );
    expect(retry()).toBeNull();
  });
});
