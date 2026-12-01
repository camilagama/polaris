// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStepFocus } from "./use-step-focus";

function mountStep(fieldsHtml = "") {
  const outside = document.createElement("button");
  const notice = document.createElement("div");
  notice.tabIndex = -1;
  const section = document.createElement("section");
  section.innerHTML = fieldsHtml;
  document.body.append(outside, notice, section);
  return {
    notice,
    noticeRef: { current: notice as HTMLElement | null },
    outside,
    section,
    sectionRef: { current: section as HTMLElement | null },
  };
}

function renderStep(step: ReturnType<typeof mountStep>, confirming: boolean) {
  return renderHook(
    ({ confirming: value }) =>
      useStepFocus(value, step.noticeRef, step.sectionRef),
    { initialProps: { confirming } }
  );
}

function settle() {
  act(() => {
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("useStepFocus: a ida à confirmação", () => {
  it("ao abrir o painel na edição, o foco não vai ao aviso", () => {
    const step = mountStep();
    renderStep(step, false);
    settle();
    expect(document.activeElement).not.toBe(step.notice);
  });

  it("ao abrir o painel já na confirmação, o foco não vai ao aviso", () => {
    const step = mountStep();
    renderStep(step, true);
    settle();
    expect(document.activeElement).not.toBe(step.notice);
  });

  it("ao ir à confirmação, o foco vai ao aviso", () => {
    const step = mountStep();
    const view = renderStep(step, false);
    view.rerender({ confirming: true });
    settle();
    expect(document.activeElement).toBe(step.notice);
  });

  it("com a confirmação inalterada, o foco não volta ao aviso depois de sair dele", () => {
    const step = mountStep();
    const view = renderHook(
      ({ confirming, noticeRef }) =>
        useStepFocus(confirming, noticeRef, step.sectionRef),
      { initialProps: { confirming: false, noticeRef: step.noticeRef } }
    );
    view.rerender({ confirming: true, noticeRef: step.noticeRef });
    settle();
    expect(document.activeElement).toBe(step.notice);
    step.notice.blur();
    view.rerender({
      confirming: true,
      noticeRef: { current: step.notice },
    });
    settle();
    expect(document.activeElement).not.toBe(step.notice);
  });

  it("sem referência do aviso, ir à confirmação não lança erro e o foco não muda", () => {
    const step = mountStep('<input id="a">');
    step.noticeRef.current = null;
    step.outside.focus();
    const view = renderStep(step, false);
    const before = document.activeElement;
    expect(before).toBe(step.outside);
    expect(() => {
      view.rerender({ confirming: true });
      settle();
    }).not.toThrow();
    expect(document.activeElement).toBe(before);
  });
});

describe("useStepFocus: a volta à edição", () => {
  it("ao voltar a editar, o foco não vai ao aviso nem a nenhum campo por conta própria", () => {
    const step = mountStep('<input id="a"><textarea></textarea>');
    step.outside.focus();
    const view = renderStep(step, true);
    view.rerender({ confirming: false });
    settle();
    expect(document.activeElement).toBe(step.outside);
    expect(document.activeElement).not.toBe(step.notice);
  });

  it("ao voltar a editar sem nada focado antes, o foco fica na página", () => {
    const step = mountStep('<input id="a">');
    const view = renderStep(step, true);
    view.rerender({ confirming: false });
    settle();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("useStepFocus: o Voltar leva ao primeiro campo editável", () => {
  it("pula o input desligado e foca o primeiro input", () => {
    const step = mountStep(
      '<input disabled id="off"><input id="a"><textarea id="t"></textarea>'
    );
    const view = renderStep(step, true);
    act(() => view.result.current());
    settle();
    expect(document.activeElement?.id).toBe("a");
  });

  it("pula o combobox com aria-disabled e foca o textarea seguinte", () => {
    const step = mountStep(
      '<div role="combobox" aria-disabled="true" tabindex="0" id="c"></div><textarea id="t"></textarea>'
    );
    const view = renderStep(step, true);
    act(() => view.result.current());
    settle();
    expect(document.activeElement?.id).toBe("t");
  });

  it("foca o combobox habilitado que vem antes dos outros campos", () => {
    const step = mountStep(
      '<div role="combobox" tabindex="0" id="c"></div><textarea id="t"></textarea><input id="a">'
    );
    const view = renderStep(step, true);
    act(() => view.result.current());
    settle();
    expect(document.activeElement?.id).toBe("c");
  });

  it("sem nenhum campo editável, não lança erro e o foco não muda", () => {
    const step = mountStep(
      '<input disabled><button id="b">Voltar</button><div role="combobox" aria-disabled="true" tabindex="0"></div>'
    );
    step.outside.focus();
    const view = renderStep(step, true);
    expect(() => {
      act(() => view.result.current());
      settle();
    }).not.toThrow();
    expect(document.activeElement).toBe(step.outside);
  });
});
