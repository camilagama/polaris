// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStepFocus } from "./use-step-focus";

function mountStep(fieldsHtml: string) {
  const notice = document.createElement("div");
  notice.tabIndex = -1;
  const section = document.createElement("section");
  section.innerHTML = fieldsHtml;
  document.body.append(notice, section);
  return {
    noticeRef: { current: notice as HTMLElement | null },
    section,
    sectionRef: { current: section as HTMLElement | null },
  };
}

function backToEditing(step: ReturnType<typeof mountStep>) {
  const view = renderHook(() =>
    useStepFocus(true, step.noticeRef, step.sectionRef)
  );
  return view.result.current;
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

describe("useStepFocus: o Voltar e os campos que ainda vão aparecer", () => {
  it("foca o campo que a volta à edição monta depois do clique", () => {
    const step = mountStep("");
    const goBack = backToEditing(step);

    goBack();
    step.section.innerHTML = '<input id="a">';
    settle();

    expect(document.activeElement?.id).toBe("a");
  });

  it("não foca nada no instante do clique, só depois que o React confirmou o passo", () => {
    const step = mountStep('<input id="a">');
    const goBack = backToEditing(step);

    goBack();

    expect(document.activeElement).toBe(document.body);
    settle();
    expect(document.activeElement?.id).toBe("a");
  });
});

describe("useStepFocus: campos desligados que o Voltar pula", () => {
  it("pula o textarea desligado e foca o input seguinte", () => {
    const step = mountStep(
      '<textarea disabled id="t"></textarea><input id="a">'
    );
    const goBack = backToEditing(step);

    goBack();
    settle();

    expect(document.activeElement?.id).toBe("a");
  });

  it("pula o combobox desligado de verdade e foca o textarea seguinte", () => {
    const step = mountStep(
      '<button role="combobox" disabled id="c"></button><textarea id="t"></textarea>'
    );
    const goBack = backToEditing(step);

    goBack();
    settle();

    expect(document.activeElement?.id).toBe("t");
  });
});
