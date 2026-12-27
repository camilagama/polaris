// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportReadyRow } from "../product-import-rows";
import { createImportRun } from "../product-import-send";
import { ImportRunStep } from "./import-run-step";
import type { ImportPause } from "./use-product-import";

const NOW = new Date("2026-10-14T15:00:00.000Z");
const ESTIMATE = /cerca de/;
const noop = () => undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const row = (n: number): ImportReadyRow => ({
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: `Produto ${n}`,
  rowNumber: n + 1,
  source: {} as ImportReadyRow["source"],
});

/** Continued from the third row 3 minutes ago, 5 of 10 answered: 3 rows in 3 minutes, 5 to go. */
function draw(props: { pause?: ImportPause; resumeAt?: number }) {
  const run = createImportRun(
    Array.from({ length: 10 }, (_, index) => row(index + 1))
  );
  run.nextIndex = 5;
  return render(
    <ImportRunStep
      bodyRef={createRef<HTMLDivElement>()}
      offline={null}
      onContinue={noop}
      onFinish={noop}
      online
      onSkip={noop}
      onStop={noop}
      pace={{ fromIndex: 2, startedAt: NOW.getTime() - 3 * 60_000 }}
      pause={props.pause ?? null}
      resumeAt={props.resumeAt ?? null}
      run={run}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

describe("ImportRunStep: a estimativa do tempo que falta", () => {
  it("vem do ritmo desde a linha em que começou e conta só as que faltam", () => {
    draw({});
    expect(screen.getByText(ESTIMATE).textContent).toBe(
      "Faltam cerca de 5 minutos."
    );
  });

  it("some na espera do servidor ocupado", () => {
    draw({ resumeAt: NOW.getTime() + 60_000 });
    expect(screen.queryByText(ESTIMATE)).toBeNull();
  });

  it("some com a importação parada", () => {
    draw({ pause: { kind: "stopped" } });
    expect(screen.queryByText(ESTIMATE)).toBeNull();
  });
});
