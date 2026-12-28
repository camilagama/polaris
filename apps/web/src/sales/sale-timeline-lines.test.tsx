// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SaleTimelineEvent } from "./sale-history-model";
import { SaleTimeline } from "./sale-timeline";

const SALE: SaleTimelineEvent = {
  at: "2026-06-10T12:00:00.000Z",
  key: "sale",
  kind: "sale",
  label: "Venda feita",
  timeText: "10/06/2026, 09:00",
  tone: "sale",
};

const returnLine = (
  key: string,
  at: string,
  timeText: string
): SaleTimelineEvent => ({
  at,
  key,
  kind: "return",
  label: "Devolução",
  timeText,
  tone: "muted",
});

const FIRST = returnLine(
  "return-a",
  "2026-06-12T13:30:00.000Z",
  "12/06/2026, 10:30"
);
const SECOND = returnLine(
  "return-b",
  "2026-06-15T17:45:00.000Z",
  "15/06/2026, 14:45"
);

/** What each line says, and the instant its time carries. */
const shown = () =>
  screen
    .getAllByRole("listitem")
    .map((line) => [
      line.textContent,
      line.querySelector("time")?.getAttribute("datetime"),
    ]);

const expected = (events: readonly SaleTimelineEvent[]) =>
  events.map((event) => [`${event.label}, ${event.timeText}`, event.at]);

afterEach(cleanup);

describe("as linhas da linha do tempo", () => {
  it("dizem cada uma a própria hora, a mesma na tela e no dateTime", () => {
    const events = [SECOND, FIRST, SALE];
    render(<SaleTimeline events={events} />);

    expect(shown()).toEqual(expected(events));
  });
});
