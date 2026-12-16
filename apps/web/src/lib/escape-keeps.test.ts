import type * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { escapeKeeps } from "./escape-keeps";

function keyEvent(key: string) {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  const event = {
    key,
    preventDefault,
    stopPropagation,
  } as unknown as React.KeyboardEvent<HTMLElement>;
  return { event, preventDefault, stopPropagation };
}

describe("escapeKeeps", () => {
  it("com a pergunta aberta, Esc mantém e não passa adiante", () => {
    const keep = vi.fn();
    const { event, preventDefault, stopPropagation } = keyEvent("Escape");

    escapeKeeps(true, keep)?.(event);

    expect(keep).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
  });

  it("outra tecla não faz nada", () => {
    const keep = vi.fn();
    const { event, preventDefault, stopPropagation } = keyEvent("Enter");

    escapeKeeps(true, keep)?.(event);

    expect(keep).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();
  });

  it("sem a pergunta aberta não há tratador", () => {
    expect(escapeKeeps(false, vi.fn())).toBeUndefined();
  });
});
