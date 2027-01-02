// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KpiCards, NoFiguresCards } from "./home-kpi-cards";
import type { HomeFigures } from "./use-home";

const TODAY = "2026-10-23";

const NOTE =
  "Sempre o dia de hoje; os outros cartões seguem o período escolhido.";

afterEach(cleanup);

describe("a ajuda de Vendas hoje sem números", () => {
  it.each([
    [
      "sem os números de hoje",
      <KpiCards
        figures={{ today: TODAY } as HomeFigures}
        key="stale"
        month={{ kind: "loading" }}
        todayShown={false}
      />,
    ],
    ["sem conexão e sem cópia", <NoFiguresCards key="offline" today={TODAY} />],
  ])("%s, diz que é sempre o dia de hoje", (_state, cards) => {
    render(cards);

    fireEvent.click(screen.getByRole("button", { name: "Sobre Vendas hoje" }));

    expect(within(screen.getByRole("dialog")).getByText(NOTE)).toBeDefined();
  });
});
