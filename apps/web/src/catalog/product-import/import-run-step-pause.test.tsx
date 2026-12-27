// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportReadyRow } from "../product-import-rows";
import { createImportRun, type ImportRun } from "../product-import-send";
import { ImportRunStep } from "./import-run-step";
import type { ImportPause } from "./use-product-import";

const NOW = new Date("2026-10-14T15:00:00.000Z");
const PRODUCT_ID = "0190f1a0-0000-7000-8000-000000000001";
const OFFLINE_SENTENCE = "Importar precisa de conexão.";
const SKIP_BUTTON = /^Pular a linha/;
const SKIP_HELP = /não teve resposta do Polaris/;
const KEEP_OPEN = /Não feche esta tela/;
const REFUSED_ADVICE = "O que entrou fica. Confira antes de continuar.";

const offlineNotice = <p id="product-import-offline">{OFFLINE_SENTENCE}</p>;
const onContinue = vi.fn();
const onSkip = vi.fn();
const onStop = vi.fn();
const noop = () => undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  onContinue.mockReset();
  onSkip.mockReset();
  onStop.mockReset();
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

/** 10 rows, 6 answered: 3 entered and 3 the store already had. */
function halfway(): ImportRun {
  const run = createImportRun(
    Array.from({ length: 10 }, (_, index) => row(index + 1))
  );
  for (const rowNumber of [2, 3, 4]) {
    run.results.set(rowNumber, {
      productId: PRODUCT_ID,
      rowNumber,
      status: "created",
    });
  }
  for (const rowNumber of [5, 6, 7]) {
    run.results.set(rowNumber, { rowNumber, status: "exists_by_name" });
  }
  run.nextIndex = 6;
  return run;
}

interface Drawing {
  online?: boolean;
  pause?: ImportPause | null;
  resumeAt?: number | null;
  run?: ImportRun;
  stopping?: boolean;
}

function draw({
  online = true,
  pause = null,
  resumeAt = null,
  run = halfway(),
  stopping = false,
}: Drawing) {
  return render(
    <ImportRunStep
      bodyRef={createRef<HTMLDivElement>()}
      offline={online ? null : offlineNotice}
      onContinue={onContinue}
      onFinish={noop}
      online={online}
      onSkip={onSkip}
      onStop={onStop}
      pace={null}
      pause={pause}
      resumeAt={resumeAt}
      run={run}
      stopping={stopping}
      timeZone="America/Sao_Paulo"
    />
  );
}

function descriptionOf(element: HTMLElement): string {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("ImportRunStep: o botão de parar depois do primeiro toque", () => {
  it.each([
    ["com linhas a caminho", null, "Parando depois desta linha…"],
    ["na espera do servidor ocupado", NOW.getTime() + 60_000, null],
  ])("%s, fica desligado e não manda parar de novo", (_, resumeAt, label) => {
    draw({ resumeAt, stopping: true });
    const stop = button(label ?? "Parar a importação");
    expect(stop.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(stop);
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe("ImportRunStep: o que envia, sem conexão", () => {
  const interrupted: ImportPause = { kind: "interrupted" };

  it("Pular a linha fica desligado, não envia e diz por que e o que faz", () => {
    draw({ online: false, pause: interrupted });
    const skip = button("Pular a linha 8");
    expect(skip.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(skip);
    expect(onSkip).not.toHaveBeenCalled();
    expect(descriptionOf(skip)).toContain(OFFLINE_SENTENCE);
    expect(descriptionOf(skip)).toContain("não teve resposta do Polaris");
  });

  it("Continuar de onde parou fica desligado, não envia e diz por quê", () => {
    draw({ online: false, pause: interrupted });
    const goOn = button("Continuar de onde parou");
    expect(goOn.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(goOn);
    expect(onContinue).not.toHaveBeenCalled();
    expect(descriptionOf(goOn)).toContain(OFFLINE_SENTENCE);
  });

  it("com conexão, Pular a linha envia", () => {
    draw({ pause: interrupted });
    fireEvent.click(button("Pular a linha 8"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe("ImportRunStep: quando Pular a linha cabe", () => {
  it.each<ImportPause>([
    { kind: "offline" },
    { kind: "stopped" },
    { kind: "rate_limited" },
    { kind: "refused", message: "O Polaris recusou o envio." },
  ])(
    "na pausa $kind, fora do teto da espera, não oferece pular nem explica o pulo",
    (pause) => {
      draw({ pause });
      expect(screen.queryByRole("button", { name: SKIP_BUTTON })).toBeNull();
      expect(screen.queryByText(SKIP_HELP)).toBeNull();
    }
  );
});

describe("ImportRunStep: o que a pausa diz", () => {
  it("é anunciada como estado, com quantos entraram e quantos faltam", () => {
    draw({ pause: { kind: "stopped" } });
    expect(screen.getByRole("status").textContent).toBe(
      "Importação parada. 3 produtos entraram; 4 faltam."
    );
  });

  it("o pedido de não fechar a tela sai na pausa e fica enquanto envia", () => {
    draw({});
    expect(screen.getByText(KEEP_OPEN)).toBeTruthy();
    cleanup();
    draw({ pause: { kind: "stopped" } });
    expect(screen.queryByText(KEEP_OPEN)).toBeNull();
  });

  it("só a recusa do servidor manda conferir antes de continuar", () => {
    draw({
      pause: { kind: "refused", message: "O Polaris recusou o envio." },
    });
    expect(screen.getByRole("alert").textContent).toContain(REFUSED_ADVICE);
  });

  it.each<ImportPause>([
    { kind: "offline" },
    { kind: "stopped" },
    { kind: "interrupted" },
    { kind: "rate_limited" },
  ])("a pausa $kind não manda conferir antes de continuar", (pause) => {
    draw({ pause });
    expect(screen.queryByText(REFUSED_ADVICE)).toBeNull();
  });
});
