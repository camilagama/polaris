// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { importStepText, StepFrame } from "./import-frame";
import type { ImportStep } from "./use-product-import";

/** The frame the three imports share: the line of each step, and what comes first in the body. */

afterEach(cleanup);

const STEP_LINES: Record<ImportStep["kind"], string> = {
  file: "Passo 1 de 4 · Arquivo",
  paused: "Passo 3 de 4 · Importando",
  paused_busy: "Passo 3 de 4 · Importando",
  preview: "Passo 2 de 4 · Prévia",
  result: "Passo 4 de 4 · Resultado",
  running: "Passo 3 de 4 · Importando",
};

describe("importStepText", () => {
  it.each(Object.entries(STEP_LINES) as [ImportStep["kind"], string][])(
    "%s: says its step",
    (kind, line) => {
      expect(importStepText(kind)).toBe(line);
    }
  );
});

describe("StepFrame", () => {
  it("starts the focused body with the offline notice, then the content", () => {
    const bodyRef = createRef<HTMLDivElement>();
    render(
      <StepFrame
        bodyRef={bodyRef}
        footer={null}
        offline={<p>aviso de conexão</p>}
      >
        <p>conteúdo do passo</p>
      </StepFrame>
    );
    const notice = screen.getByText("aviso de conexão");
    expect(bodyRef.current?.firstElementChild).toBe(notice);
    expect(notice.nextElementSibling?.textContent).toBe("conteúdo do passo");
  });
});
