// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportReadyRow } from "../product-import-rows";
import { createImportRun } from "../product-import-send";
import { ImportRunStep } from "./import-run-step";

const noop = () => undefined;
const SKIP_NAME = "Pular a linha 2";

const NOW = new Date("2026-10-14T15:00:00.000Z");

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

function draw(online: boolean) {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const run = createImportRun(
    [row(1), row(2), row(3)],
    () => ids.shift() ?? "z"
  );
  return render(
    <ImportRunStep
      bodyRef={createRef<HTMLDivElement>()}
      offline={null}
      onContinue={noop}
      onFinish={noop}
      online={online}
      onSkip={noop}
      onStop={noop}
      pace={null}
      pause={{ kind: "interrupted" }}
      resumeAt={null}
      run={run}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

describe("the skip button of the import", () => {
  it("is described by the help of the skip, and by the offline reason first when there is no connection", () => {
    draw(true);
    expect(
      screen
        .getByRole("button", { name: SKIP_NAME })
        .getAttribute("aria-describedby")
    ).toBe("product-import-skip-help");
    cleanup();
    draw(false);
    expect(
      screen
        .getByRole("button", { name: SKIP_NAME })
        .getAttribute("aria-describedby")
    ).toBe("product-import-offline product-import-skip-help");
  });
});
